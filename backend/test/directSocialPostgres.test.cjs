const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createDirectSocialComposition } = require('../src/modules/customer-identity/services/directSocialComposition');

test('real PostgreSQL enforces the auth migrations, shared challenges, identity linking and revocation', async () => {
  const connection = new URL(process.env.FITPOD_AUTH_FIXTURE_URL);
  assert.equal(connection.hostname, '127.0.0.1');
  assert.equal(connection.port, '54419');
  assert.equal(connection.pathname, '/fitpod_auth_fixture');
  assert.equal(connection.search, '');
  const pools = Array.from({ length: 2 }, () => new Pool({ connectionString: connection.href, ssl: false, max: 1 }));
  const [pool] = pools;
  const sql = name => readFileSync(resolve(__dirname, '../database/migrations', name), 'utf8');

  try {
    const { rows: [target] } = await pool.query(`SELECT current_database() AS name,
      to_regclass('public.users') IS NULL AS empty`);
    assert.deepEqual(target, { name: 'fitpod_auth_fixture', empty: true });
    await pool.query(`
      CREATE TABLE public.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar NOT NULL, email varchar NOT NULL UNIQUE,
        password_hash text NOT NULL, user_type varchar NOT NULL, account_status varchar NOT NULL,
        deleted_at timestamptz
      );
      CREATE TABLE public.customer_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE NOT NULL REFERENCES public.users(id),
        phone varchar, height numeric, weight numeric
      );
      CREATE TABLE public.wallets (
        customer_id uuid PRIMARY KEY REFERENCES public.customer_profiles(id), balance numeric NOT NULL
      );
      CREATE TABLE public.better_auth_user_mappings (id uuid PRIMARY KEY, fitpod_user_id uuid REFERENCES public.users(id));
    `);
    await pool.query(sql('20261204_create_user_auth_providers.sql'));
    const password = 'fixture-password-only';
    const { rows: [existing] } = await pool.query(`INSERT INTO public.users (name,email,password_hash,user_type,account_status)
      VALUES ('Existing','existing@gmail.com',$1,'CUSTOMER','ACTIVE') RETURNING id`, [await bcrypt.hash(password, 4)]);
    await pool.query('INSERT INTO public.customer_profiles (user_id) VALUES ($1)', [existing.id]);
    await pool.query('INSERT INTO public.better_auth_user_mappings VALUES (gen_random_uuid(), $1)', [existing.id]);
    await pool.query(`INSERT INTO public.user_auth_providers (user_id, provider, provider_user_id)
      VALUES ($1, 'FACEBOOK', 'legacy-subject')`, [existing.id]);

    await pool.query(sql('20261206_create_revoked_auth_sessions.sql'));
    await pool.query(sql('20261209_direct_social_runtime.sql'));
    await pool.query(sql('20261221_customer_passwordless_email.sql'));
    // The CONCURRENTLY statement needs its own query outside a transaction.
    for (const statement of sql('20261209_users_fitpod_canonical_email_unique.sql').split(';')) {
      if (statement.trim()) await pool.query(statement);
    }

    const { generateKeyPair, SignJWT } = await import('jose');
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const env = { DIRECT_SOCIAL_AUTH_ENABLED: 'true', GOOGLE_CLIENT_ID: 'fixture-web', GOOGLE_ANDROID_CLIENT_ID: 'fixture-android' };
    // Opt in only on a dedicated disposable cluster with a fixture administrator.
    const restricted = process.env.FITPOD_AUTH_ROLE_FIXTURE === '1';
    if (restricted) {
      await pool.query(`
        CREATE ROLE fitpod_shared_runtime NOLOGIN;
        ALTER TABLE public.customer_profiles ADD COLUMN updated_at timestamptz;
        GRANT USAGE ON SCHEMA public TO fitpod_shared_runtime;
        GRANT SELECT, INSERT ON users, customer_profiles, user_auth_providers, revoked_auth_sessions TO fitpod_shared_runtime;
        GRANT UPDATE ON users TO fitpod_shared_runtime;
        GRANT UPDATE (direct_issuer) ON user_auth_providers TO fitpod_shared_runtime;
        GRANT SELECT, INSERT (customer_id, balance) ON wallets TO fitpod_shared_runtime;
        GRANT SELECT, INSERT, DELETE ON direct_social_consumed_credentials, direct_social_google_challenges TO fitpod_shared_runtime;
        GRANT UPDATE (credential_hash) ON direct_social_consumed_credentials TO fitpod_shared_runtime;
        GRANT UPDATE (proof_hash) ON direct_social_google_challenges TO fitpod_shared_runtime;
      `);
      for (const runtime of pools) {
        await runtime.query('SET ROLE fitpod_shared_runtime');
        assert.equal((await runtime.query('SELECT current_user')).rows[0].current_user, 'fitpod_shared_runtime');
      }
    }
    const runtimes = pools.map(value => createDirectSocialComposition(value, env, publicKey));
    const providerToken = async (nonce, subject, email) => new SignJWT({ nonce, email, email_verified: true,
      name: 'Fixture Customer', azp: 'fixture-android' }).setProtectedHeader({ alg: 'RS256' })
      .setIssuer('https://accounts.google.com').setAudience('fixture-web').setSubject(subject)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    process.env.JWT_SECRET = 'fixture-key-never-used-outside-postgresql-test';

    const origin = await runtimes[0].issueGoogleNonce();
    const unrelated = await runtimes[1].issueGoogleNonce();
    const credential = { idToken: await providerToken(origin.nonce, 'new-google-account', 'new@gmail.com'), nonceProof: origin.nonceProof };
    await assert.rejects(runtimes[1].socialLogin('GOOGLE', { ...credential, nonceProof: unrelated.nonceProof }),
      { code: 'INVALID_OR_REPLAYED_CREDENTIAL' });
    const attempts = await Promise.allSettled(runtimes.map(runtime => runtime.socialLogin('GOOGLE', credential)));
    const [winner] = attempts.filter(result => result.status === 'fulfilled');
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(attempts.find(result => result.status === 'rejected').reason.code, 'INVALID_OR_REPLAYED_CREDENTIAL');
    const { token, user } = winner.value;
    assert.equal(jwt.verify(token, process.env.JWT_SECRET).userId, user.id);
    assert.equal(user.email, 'new@gmail.com');
    assert.notEqual(user.id, existing.id);
    const stored = await pool.query(`SELECT direct_issuer FROM public.user_auth_providers WHERE user_id = $1`, [user.id]);
    assert.equal(stored.rows[0].direct_issuer, 'https://accounts.google.com');

    if (restricted) {
      const { createDirectSocialHandler } = require('../src/modules/customer-identity/controllers/directSocialController');
      const { requestLine, isRequestLine } = require('../src/shared/http/developmentRequestLog');
      const signIn = async () => {
        const challenge = await runtimes[0].issueGoogleNonce();
        const req = { method: 'POST', originalUrl: '/api/auth/google', is: () => true, body: {
          idToken: await providerToken(challenge.nonce, 'new-google-account', 'new@gmail.com'),
          nonceProof: challenge.nonceProof,
        } };
        const res = { set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
        await createDirectSocialHandler('GOOGLE', runtimes[0])(req, res);
        return { res, line: requestLine(req, res, 1) };
      };
      const failed = await signIn();
      assert.equal(failed.res.statusCode, 500);
      assert.equal(failed.res.authFailureCode, '42501');
      assert.equal(failed.res.body.data.code, 'SOCIAL_AUTH_FAILED');
      assert.ok(isRequestLine(failed.line));
      assert.match(failed.line, /db_permission_42501$/);
      await pool.query('RESET ROLE');
      await pool.query(readFileSync(resolve(__dirname, '../database/permissions/google_profile_lock_review.sql'), 'utf8'));
      await pool.query('SET ROLE fitpod_shared_runtime');
      await assert.rejects(pool.query('UPDATE customer_profiles SET phone = NULL WHERE false'), { code: '42501' });
      const restored = await signIn();
      assert.equal(restored.res.statusCode, 200);
      assert.equal(jwt.verify(restored.res.body.data.token, process.env.JWT_SECRET).userId, user.id);
    }
    const first = await runtimes[0].issueGoogleNonce();
    const firstToken = await providerToken(first.nonce, 'existing-google-account', 'existing@gmail.com');
    await assert.rejects(runtimes[0].socialLogin('GOOGLE', { idToken: firstToken, nonceProof: first.nonceProof }),
      { code: 'ACCOUNT_LINKING_REQUIRED' });
    const second = await runtimes[1].issueGoogleNonce();
    const secondToken = await providerToken(second.nonce, 'existing-google-account', 'unrelated@gmail.com');
    assert.deepEqual(await runtimes[1].socialLogin('GOOGLE', { idToken: secondToken, nonceProof: second.nonceProof },
      { userId: existing.id, password }), { linked: true });
    await assert.rejects(pool.query(`INSERT INTO public.users (name,email,password_hash,user_type,account_status)
      VALUES ('Duplicate',' NEW@gmail.com ','fixture','CUSTOMER','ACTIVE')`), { code: '23505' });
    if (restricted) await pool.query('RESET ROLE');
    const history = await pool.query(`SELECT
      (SELECT count(*)::int FROM public.better_auth_user_mappings WHERE fitpod_user_id = $1) AS better_auth_count,
      (SELECT direct_issuer FROM public.user_auth_providers WHERE provider_user_id = 'legacy-subject') AS legacy_issuer,
      (SELECT count(*)::int FROM public.customer_profiles) AS profile_count`, [existing.id]);
    assert.deepEqual(history.rows[0], { better_auth_count: 1, legacy_issuer: null, profile_count: 2 });
    if (restricted) await pool.query('SET ROLE fitpod_shared_runtime');
    const dbModule = require.resolve('../src/shared/db/db');
    // Exercise the real auth paths while confining them to the verified fixture connection.
    require.cache[dbModule] = { id: dbModule, filename: dbModule, loaded: true, exports: pools[1] };
    const customerAuth = require('../src/modules/customer-identity/middleware/customerAuth');
    const authorization = `Bearer ${token}`;
    const checkSession = async () => {
      let status;
      const response = { status(value) { status = value; return this; }, json() {} };
      await customerAuth({ headers: { authorization } }, response, error => {
        if (error) throw error;
        status = 200;
      });
      return status;
    };
    assert.equal(await checkSession(), 200);
    require.cache[dbModule].exports = pool;
    const { revokeSession } = require('../src/modules/customer-identity/services/authService');
    await revokeSession(authorization);
    assert.equal(await checkSession(), 401);
  } finally {
    await Promise.all(pools.map(value => value.end()));
  }
});
