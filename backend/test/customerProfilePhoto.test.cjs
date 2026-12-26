const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const express = require('express');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const { pgBin, startFixtureDatabase } = require('../tests/fixtures/staffSessionPostgres');

const makePng = (width, height, background) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

test('profile photo migration and owner-scoped image lifecycle on disposable PostgreSQL',
  { skip: !pgBin, timeout: 120_000 }, async t => {
    const pool = await startFixtureDatabase(t, { initialize: db => db.query(`
      CREATE TABLE public.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_type text NOT NULL,
        name text, email text UNIQUE, password_hash text, account_status text NOT NULL, deleted_at timestamptz);
      CREATE TABLE public.customer_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE REFERENCES public.users(id), phone text, height numeric, weight numeric);
      CREATE TABLE public.revoked_auth_sessions (token_hash text PRIMARY KEY, expires_at timestamptz);
      INSERT INTO public.users (user_type, account_status) VALUES ('CUSTOMER','ACTIVE'), ('CUSTOMER','ACTIVE');
      INSERT INTO public.customer_profiles (user_id,phone) SELECT id,'fixture' FROM public.users;
    `) });
    const customers = () => pool.query('SELECT * FROM public.customer_profiles ORDER BY user_id').then(r => r.rows);
    const original = await customers();
    const dbPath = require.resolve('../src/shared/db/db');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: pool };
    const key = 'profile-photo-local-fixture-only';
    process.env.JWT_SECRET = key;
    const password = 'fixture-password-only';
    const hash = await bcrypt.hash(password, 4);
    const emails = ['photo-a@example.invalid', 'photo-b@example.invalid'];
    for (const [i, customer] of original.entries()) {
      await pool.query('UPDATE public.users SET email=$2, name=$2, password_hash=$3 WHERE id=$1', [customer.user_id, emails[i], hash]);
    }
    const { login } = require('../src/modules/customer-identity/services/authService');
    const signIn = email => login({ email, password, customerOnly: true }).then(result => result.token);
    const routes = require('../src/modules/customer-identity/routes/profileRoutes');
    const app = express().use(express.json()).use('/api/auth/profile', routes);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const [a,b] = await Promise.all(emails.map(signIn));
      const photo = (method, who, bytes, type = 'image/png', query = '') => fetch(
        `http://127.0.0.1:${server.address().port}/api/auth/profile/photo${query}`, {
          method, headers: { ...(who && { Authorization: `Bearer ${who}` }), ...(bytes && { 'Content-Type': type }) }, body: bytes,
        });
      assert.equal((await photo('GET')).status, 401);
      assert.equal((await photo('GET', a)).status, 503);
      await pool.query(readFileSync(join(__dirname, '../database/proposals/customer_profile_photo_storage.sql'), 'utf8'));
      assert.deepEqual(await customers(), original);
      assert.equal((await photo('GET', a)).status, 204);
      assert.equal((await photo('PUT', a, Buffer.from('<svg/>'), 'image/png')).status, 415);
      assert.equal((await photo('PUT', a, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).status, 400);
      const huge = await makePng(4100, 1, 'blue');
      assert.equal((await photo('PUT', a, huge)).status, 400);
      assert.equal((await photo('PUT', a, Buffer.alloc(4 * 1024 * 1024 + 1))).status, 413);
      const input = await makePng(600, 400, 'red');
      assert.equal((await photo('PUT', undefined, input)).status, 401);
      const uploaded = await photo('PUT', a, input);
      assert.equal(uploaded.status, 200);
      assert.match(uploaded.headers.get('cache-control'), /no-store/);
      assert.equal(uploaded.headers.get('content-type'), 'image/webp');
      const webp = Buffer.from(await uploaded.arrayBuffer());
      const metadata = await sharp(webp).metadata();
      assert.equal(metadata.format, 'webp');
      assert.equal(metadata.width, 384);
      assert.ok(webp.length <= 256 * 1024);
      assert.equal((await photo('GET', b, undefined, undefined, `?id=${original[0].id}`)).status, 204);
      assert.equal((await photo('DELETE', b, undefined, undefined, `?id=${original[0].id}`)).status, 204);
      assert.deepEqual(Buffer.from(await (await photo('GET', a)).arrayBuffer()), webp);
      const changed = Buffer.from(await (await photo('PUT', a, await makePng(100, 100, 'blue'))).arrayBuffer());
      assert.notDeepEqual(changed, webp);
      assert.deepEqual(Buffer.from(await (await photo('GET', await signIn(emails[0]))).arrayBuffer()), changed);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.customer_profile_photos')).rows[0].n, 1);
      assert.equal((await photo('DELETE', a)).status, 204);
      assert.equal((await photo('DELETE', a)).status, 204);
      assert.equal((await photo('GET', a)).status, 204);
      assert.deepEqual(await customers(), original);
      await pool.query('DROP TABLE public.customer_profile_photos');
      assert.deepEqual(await customers(), original);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
