const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const bcrypt = require('bcryptjs');
const { pgBin, startFixtureDatabase } = require('../tests/fixtures/staffSessionPostgres');

test('Google production schema proposal preserves existing accounts and gates rollback',
  { skip: !pgBin, timeout: 100_000 }, async t => {
    const pool = await startFixtureDatabase(t, { initialize: db => db.query(`
      CREATE TABLE public.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text NOT NULL UNIQUE,
        password_hash text NOT NULL, user_type text NOT NULL CHECK (user_type IN ('CUSTOMER','STAFF')),
        account_status text NOT NULL, deleted_at timestamptz, updated_at timestamptz DEFAULT now()
      );
      CREATE UNIQUE INDEX users_fitpod_canonical_email_unique ON public.users(lower(btrim(email)));
      CREATE TABLE public.customer_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL REFERENCES public.users(id),
        phone text, height numeric, weight numeric
      );
      CREATE TABLE public.wallets (customer_id uuid PRIMARY KEY REFERENCES public.customer_profiles(id), balance numeric NOT NULL);
      CREATE TABLE public.user_auth_providers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(id),
        provider text NOT NULL, provider_user_id text NOT NULL, direct_issuer text,
        UNIQUE (provider, provider_user_id), UNIQUE (user_id, provider)
      );
      CREATE TABLE public.direct_social_google_challenges (proof_hash text PRIMARY KEY, nonce_hash text NOT NULL, expires_at timestamptz NOT NULL);
      CREATE TABLE public.direct_social_consumed_credentials (
        provider text, credential_hash text, expires_at timestamptz NOT NULL, PRIMARY KEY (provider, credential_hash)
      );
      CREATE TABLE public.roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL);
      CREATE TABLE public.staff_profiles (user_id uuid PRIMARY KEY REFERENCES public.users(id), role_id uuid REFERENCES public.roles(id));
      CREATE TABLE public.fixture_staff_revocations (user_id uuid);
      CREATE FUNCTION public.fixture_revoke_staff_session() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF OLD.user_type = 'STAFF' AND NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
          INSERT INTO public.fixture_staff_revocations VALUES (NEW.id);
        END IF; RETURN NEW; END $$;
      CREATE TRIGGER fixture_staff_session AFTER UPDATE OF password_hash ON public.users
        FOR EACH ROW EXECUTE FUNCTION public.fixture_revoke_staff_session();
    `) });
    const path = name => join(__dirname, '../database/proposals', name);
    const migration = readFileSync(path('production_google_web_passwordless.sql'), 'utf8');
    const rollback = readFileSync(path('production_google_web_passwordless_rollback.sql'), 'utf8');
    async function execute(sql) {
      const client = await pool.connect();
      try { await client.query(sql); }
      catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    }

    const password = 'local-fixture-password';
    const hash = await bcrypt.hash(password, 4);
    await pool.query(`INSERT INTO public.users (name,email,password_hash,user_type,account_status) VALUES
      ('Customer','known@gmail.com',$1,'CUSTOMER','ACTIVE'), ('Linked','linked@gmail.com',$1,'CUSTOMER','ACTIVE'),
      ('Administrator','admin@example.invalid',$1,'STAFF','ACTIVE'), ('Cafe','cafe@example.invalid',$1,'STAFF','SUSPENDED')`, [hash]);
    await pool.query(`INSERT INTO public.customer_profiles (user_id) SELECT id FROM public.users WHERE user_type = 'CUSTOMER';
      INSERT INTO public.wallets SELECT id,0 FROM public.customer_profiles;
      INSERT INTO public.user_auth_providers (user_id,provider,provider_user_id,direct_issuer)
        SELECT id,'GOOGLE','existing-subject','https://accounts.google.com' FROM public.users WHERE name = 'Linked';
      INSERT INTO public.roles (code) VALUES ('ADMIN'),('CAFE_STAFF');
      INSERT INTO public.staff_profiles SELECT u.id,r.id FROM public.users u JOIN public.roles r
        ON r.code = CASE u.name WHEN 'Administrator' THEN 'ADMIN' ELSE 'CAFE_STAFF' END WHERE u.user_type = 'STAFF';`);
    const snapshot = () => pool.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(u)-'email_verification_status' ORDER BY id) FROM public.users u) AS users,
      (SELECT jsonb_agg(to_jsonb(g) ORDER BY id) FROM public.user_auth_providers g) AS mappings,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY user_id) FROM public.staff_profiles s) AS staff,
      (SELECT jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgname) FROM pg_trigger
       WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal) AS triggers,
      (SELECT count(*)::int FROM public.fixture_staff_revocations) AS revocations`).then(r => r.rows[0]);
    const before = await snapshot();
    await execute(migration);
    assert.deepEqual(await snapshot(), before);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.users WHERE email_verification_status IS NOT NULL')).rows[0].n, 0);
    await execute(rollback);
    assert.deepEqual(await snapshot(), before);
    await execute(migration);

    await assert.rejects(pool.query("UPDATE public.users SET password_hash=NULL,email_verification_status='verified' WHERE name='Administrator'"), { code: '23514' });
    await assert.rejects(pool.query("UPDATE public.users SET password_hash=NULL,email_verification_status='verified' WHERE name='Cafe'"), { code: '23514' });
    await assert.rejects(pool.query("UPDATE public.users SET password_hash=NULL WHERE name='Customer'"), { code: '23514' });
    await assert.rejects(pool.query("UPDATE public.users SET email=NULL WHERE name='Customer'"), { code: '23502' });
    await assert.rejects(pool.query("UPDATE public.users SET email_verification_status='unverified' WHERE name='Customer'"), { code: '23514' });
    await assert.rejects(pool.query("UPDATE public.users SET email=' KNOWN@gmail.com ' WHERE name='Linked'"), { code: '23505' });

    const { generateKeyPair, SignJWT } = await import('jose');
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const audience = 'fixture-web.apps.googleusercontent.com';
    process.env.JWT_SECRET = 'production-google-proposal-disposable-fixture-only';
    const { createDirectSocialComposition } = require('../src/modules/customer-identity/services/directSocialComposition');
    const runtime = createDirectSocialComposition(pool, {
      DIRECT_SOCIAL_AUTH_ENABLED: 'true', GOOGLE_WEB_CLIENT_ID: audience, GOOGLE_CLIENT_ID: audience,
    }, publicKey);
    const credential = async (subject, email) => {
      const { nonce, nonceProof } = await runtime.googleWeb.issueGoogleNonce();
      const idToken = await new SignJWT({ nonce, email, email_verified: true, name: 'Google Fixture' })
        .setProtectedHeader({ alg: 'RS256' }).setIssuer('https://accounts.google.com').setAudience(audience)
        .setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return { idToken, nonceProof };
    };
    const existing = await runtime.googleWeb.socialLogin('GOOGLE', await credential('existing-subject', 'changed@gmail.com'));
    assert.equal(existing.user.email, 'linked@gmail.com');
    const known = await pool.query("SELECT id FROM public.users WHERE name='Customer'").then(r => r.rows[0].id);
    await assert.rejects(runtime.googleWeb.socialLogin('GOOGLE', await credential('new-link', 'known@gmail.com')), { code: 'ACCOUNT_LINKING_REQUIRED' });
    await assert.rejects(runtime.socialLogin('GOOGLE', await credential('new-link', 'known@gmail.com'),
      { userId: known, password: 'wrong-fixture-password' }), { code: 'ACCOUNT_REAUTHENTICATION_REQUIRED' });
    assert.deepEqual(await runtime.socialLogin('GOOGLE', await credential('new-link', 'known@gmail.com'),
      { userId: known, password }), { linked: true });
    await assert.rejects(runtime.googleWeb.socialLogin('GOOGLE', await credential('non-authoritative', 'new@example.net')),
      { code: 'PROVIDER_PROFILE_INCOMPLETE' });

    const freshCredential = await credential('new-customer', 'new@gmail.com');
    const fresh = await runtime.googleWeb.socialLogin('GOOGLE', freshCredential);
    await assert.rejects(runtime.googleWeb.socialLogin('GOOGLE', freshCredential), { code: 'INVALID_OR_REPLAYED_CREDENTIAL' });
    const { rows } = await pool.query(`SELECT u.password_hash,u.email_verification_status,u.user_type,w.balance,g.provider_user_id
      FROM public.users u JOIN public.customer_profiles p ON p.user_id=u.id JOIN public.wallets w ON w.customer_id=p.id
      JOIN public.user_auth_providers g ON g.user_id=u.id WHERE u.id=$1`, [fresh.user.id]);
    assert.deepEqual(rows, [{ password_hash: null, email_verification_status: 'verified', user_type: 'CUSTOMER', balance: '0', provider_user_id: 'new-customer' }]);
    const after = await snapshot();
    await assert.rejects(execute(rollback), { code: 'P0001' });
    assert.deepEqual(await snapshot(), after);
  });
