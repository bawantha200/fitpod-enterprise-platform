const assert = require('node:assert/strict');
const { test } = require('node:test');
const { pgBin, startFixtureDatabase } = require('../tests/fixtures/staffSessionPostgres');

test('customer registration and profile changes commit together on local PostgreSQL',
  { skip: !pgBin, timeout: 90_000 }, async t => {
    const pool = await startFixtureDatabase(t, { initialize: db => db.query(`
      CREATE TABLE public.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text UNIQUE,
        password_hash text, user_type text NOT NULL CHECK (user_type IN ('CUSTOMER', 'STAFF')),
        account_status text NOT NULL, deleted_at timestamptz, updated_at timestamptz DEFAULT now(),
        email_verification_status text
      );
      CREATE UNIQUE INDEX users_fitpod_canonical_email_unique ON public.users(lower(btrim(email)));
      CREATE TABLE public.customer_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE REFERENCES public.users(id),
        phone text, date_of_birth date, height numeric, weight numeric, updated_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.wallets (
        customer_id uuid PRIMARY KEY REFERENCES public.customer_profiles(id), balance numeric NOT NULL
      );
      CREATE TABLE public.user_auth_providers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.users(id),
        provider text NOT NULL, provider_user_id text NOT NULL, direct_issuer text,
        UNIQUE (provider, provider_user_id), UNIQUE (user_id, provider)
      );
      CREATE TABLE public.direct_social_google_challenges (
        proof_hash text PRIMARY KEY, nonce_hash text NOT NULL, expires_at timestamptz NOT NULL
      );
      CREATE TABLE public.direct_social_consumed_credentials (
        provider text, credential_hash text, expires_at timestamptz NOT NULL, PRIMARY KEY (provider, credential_hash)
      );
    `) });
    const dbPath = require.resolve('../src/shared/db/db');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
    process.env.JWT_SECRET = 'customer-transaction-test-only';
    const { register, login } = require('../src/modules/customer-identity/services/authService');
    const { getProfile, updatePersonal, updateMeasurements } = require('../src/modules/customer-identity/services/customerProfile');
    const account = { name: 'Test Customer', email: 'customer@example.invalid', password: 'fixture-password' };
    const snapshot = () => pool.query(`SELECT u.id, u.user_type, p.user_id, w.balance
      FROM public.users u LEFT JOIN public.customer_profiles p ON p.user_id = u.id
      LEFT JOIN public.wallets w ON w.customer_id = p.id ORDER BY u.user_type`);

    for (const table of ['customer_profiles', 'wallets']) {
      await pool.query(`ALTER TABLE public.${table} ADD CONSTRAINT fixture_block_insert CHECK (false)`);
      await assert.rejects(register(account), { code: '23514' });
      assert.deepEqual((await snapshot()).rows, []);
      await pool.query(`ALTER TABLE public.${table} DROP CONSTRAINT fixture_block_insert`);
    }

    const attempts = await Promise.allSettled([register(account), register({ ...account, email: account.email.toUpperCase() })]);
    const succeeded = attempts.filter(result => result.status === 'fulfilled');
    assert.equal(succeeded.length, 1);
    assert.equal(attempts.find(result => result.status === 'rejected').reason.statusCode, 409);
    await assert.rejects(register(account), { statusCode: 409 });
    const { id } = succeeded[0].value.user;
    assert.equal((await login(account)).user.id, id);
    assert.deepEqual((await snapshot()).rows, [{ id, user_type: 'CUSTOMER', user_id: id, balance: '0' }]);

    await pool.query(`INSERT INTO public.users (name, email, user_type, account_status)
      VALUES ('Operator', 'staff@example.invalid', 'STAFF', 'ACTIVE')`);
    const [, operator] = (await snapshot()).rows;
    assert.equal(operator.user_type, 'STAFF');
    assert.equal(operator.user_id, null);
    await assert.rejects(updateMeasurements(operator.id, { height: 172.5, weight: 70.25 }), { statusCode: 404 });

    await updatePersonal(id, { name: 'Updated Customer', phone: null, dateOfBirth: null });
    await updateMeasurements(id, { height: 172.5, weight: 70.25 });
    const saved = await getProfile(id);
    assert.equal(saved.name, 'Updated Customer');
    assert.equal(saved.height, '172.5');
    assert.equal(saved.weight, '70.25');

    const { generateKeyPair, SignJWT } = await import('jose');
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const { createDirectSocialComposition } = require('../src/modules/customer-identity/services/directSocialComposition');
    const audience = 'fixture-web.apps.googleusercontent.com';
    const { googleWeb } = createDirectSocialComposition(pool,
      { DIRECT_SOCIAL_AUTH_ENABLED: 'true', GOOGLE_WEB_CLIENT_ID: audience }, publicKey);
    const googleLogin = async (email = 'fixture-google@gmail.com', subject = 'fixture-subject', link) => {
      const { nonce, nonceProof } = await googleWeb.issueGoogleNonce();
      const idToken = await new SignJWT({ nonce, email, email_verified: true, name: 'Google Fixture' })
        .setProtectedHeader({ alg: 'RS256' }).setIssuer('https://accounts.google.com').setAudience(audience)
        .setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return googleWeb.socialLogin('GOOGLE', { idToken, nonceProof }, link);
    };
    const googleAttempts = await Promise.all([googleLogin(), googleLogin()]);
    const googleId = googleAttempts[0].user.id;
    assert.equal(googleAttempts[1].user.id, googleId);
    assert.equal((await googleLogin('changed-google@gmail.com')).user.id, googleId);
    const { rows: google } = await pool.query(`SELECT u.email, u.password_hash, u.email_verification_status,
      p.user_id, w.balance, g.provider_user_id, g.direct_issuer FROM public.users u
      JOIN public.customer_profiles p ON p.user_id = u.id JOIN public.wallets w ON w.customer_id = p.id
      JOIN public.user_auth_providers g ON g.user_id = u.id AND g.provider = 'GOOGLE' WHERE u.id = $1`, [googleId]);
    assert.deepEqual(google, [{ email: 'fixture-google@gmail.com', password_hash: null,
      email_verification_status: 'verified', user_id: googleId, balance: '0', provider_user_id: 'fixture-subject',
      direct_issuer: 'https://accounts.google.com' }]);
    const linkGoogle = password => googleLogin('link-fixture@gmail.com', 'link-fixture-subject', { userId: id, password });
    await assert.rejects(linkGoogle('incorrect-password'), { code: 'ACCOUNT_REAUTHENTICATION_REQUIRED' });
    assert.equal((await pool.query('SELECT 1 FROM public.user_auth_providers WHERE user_id = $1', [id])).rowCount, 0);
    assert.deepEqual(await linkGoogle(account.password), { linked: true });
    const linkedLogin = await googleLogin('changed-link-fixture@gmail.com', 'link-fixture-subject');
    assert.equal(linkedLogin.user.id, id);
    assert.equal(linkedLogin.user.email, account.email);
    assert.equal((await login(account)).user.id, id);
    assert.equal((await snapshot()).rows.length, 3);
  });
