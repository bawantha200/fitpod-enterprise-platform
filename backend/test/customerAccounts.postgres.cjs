// Explicit opt-in. Empty fixture tables in a private schema, never branch data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { readTestDatabase } = require('../scripts/android-dev-test-database.cjs');
const jwt = require('jsonwebtoken');

const local = process.env.FITPOD_LOCAL_RECOVERY_REHEARSAL === 'true';

test('isolated PostgreSQL recovery, session and friendship authorization', async t => {
  const target = local ? null : readTestDatabase(require('dotenv').parse(readFileSync(__dirname + '/../.env')));
  if (!local) assert.equal(target.endpoint, 'ep-broad-math-aopbqy5h');
  const pool = new Pool({ ...(local ? {
    host: '127.0.0.1', port: 56283, database: 'postgres', user: 'rehearsal', ssl: false,
  } : target.options), connectionTimeoutMillis: 15000 });
  const schema = 'account_test_' + randomUUID().replaceAll('-', '');
  t.after(async () => pool.end());
  if (!local) {
    const check = await pool.query("SELECT current_setting('neon.branch_id') b");
    assert.equal(check.rows[0].b, 'br-empty-thunder-aomginpm');
  }
  const sql = s => s.replaceAll('public.', schema + '.');
  const db = { query: (s, p) => pool.query(sql(s.replace(/FROM (users|revoked_auth_sessions|customer_friend_requests|customer_profiles)\b/g, 'FROM public.$1')
    .replace(/(JOIN|UPDATE|INTO) (users|customer_profiles|customer_friend_requests)\b/g, '$1 public.$2')), p) };
  if (local) await pool.query(`CREATE TEMP TABLE local_friends (
    id uuid DEFAULT gen_random_uuid(), sender_customer_id uuid, receiver_customer_id uuid, status text,
    created_at timestamp DEFAULT now(), updated_at timestamp, deleted_at timestamp);
    CREATE UNIQUE INDEX ON local_friends (least(sender_customer_id,receiver_customer_id),
      greatest(sender_customer_id,receiver_customer_id)) WHERE deleted_at IS NULL AND status IN ('PENDING','ACCEPTED')`);
  await pool.query('CREATE SCHEMA ' + schema);
  try {
    await pool.query(sql(`CREATE TABLE public.users(id uuid PRIMARY KEY, name text, email text, password_hash text,
      user_type text, account_status text DEFAULT 'ACTIVE', deleted_at timestamp, updated_at timestamp,
      email_verification_status text);
      CREATE TABLE public.user_auth_providers(id uuid DEFAULT gen_random_uuid(),user_id uuid,provider text,provider_user_id text);
      CREATE TABLE public.customer_profiles(id uuid default gen_random_uuid(),user_id uuid,phone text,height numeric,weight numeric);
      CREATE TABLE public.revoked_auth_sessions(token_hash text,expires_at timestamptz);
      CREATE TABLE public.customer_friend_requests (LIKE source_table INCLUDING DEFAULTS INCLUDING INDEXES INCLUDING CONSTRAINTS);`).replace('source_table',local ? 'local_friends' : 'public.customer_friend_requests'));
    await db.query("INSERT INTO public.users(id,name,user_type) VALUES(gen_random_uuid(),'Existing','ADMIN')");
    await pool.query(sql(readFileSync(__dirname + '/../database/proposals/customer_password_recovery.sql', 'utf8')));
    assert.deepEqual((await db.query('SELECT name,customer_session_version,customer_password_confirmed FROM public.users')).rows,
      [{name:'Existing',customer_session_version:null,customer_password_confirmed:false}]);
    const [a,b,c,d] = Array.from({ length: 4 }, () => randomUUID());
    const hash = await require('bcryptjs').hash('old-password', 4);
    await db.query(`INSERT INTO public.users(id,name,email,password_hash,user_type) VALUES
      ($1,'Test One','one@example.test',$5,'CUSTOMER'),($2,'Test Two','two@example.test',NULL,'CUSTOMER'),
      ($3,'Test Three','three@example.test',$5,'CUSTOMER'),($4,'Test Staff','staff@example.test',$5,'STAFF')`,[a,b,c,d,hash]);
    await db.query("INSERT INTO public.customer_profiles(user_id,phone) SELECT id,'private' FROM public.users");
    const dbPath = require.resolve('../src/shared/db/db');
    require.cache[dbPath] = { exports: db, loaded: true };
    process.env.JWT_SECRET = randomUUID();
    const auth = require('../src/modules/customer-identity/services/authService');
    const { createDirectSocialIdentityRepository } = require('../src/modules/customer-identity/repositories/directSocialIdentityRepository');
    const repository = createDirectSocialIdentityRepository({
      pool: { async connect() {
        const client = await pool.connect();
        return { query: (s,p) => client.query(sql(s),p), release: () => client.release() };
      } },
      isDirectMapping: async () => true, recordDirectMapping: async () => true, existingOnly: true,
    });
    const identity = { provider:'GOOGLE', subject:'fixture', verified:true, issuer:'https://accounts.google.com',
      email:'ONE@example.test', emailEvidence:'google-verified' };
    const social = async work => repository.withIdentityTransaction(identity, identity.email, work);
    const link = password => social(tx => tx.linkDirectCustomer({userId:a,password},null));
    await assert.rejects(link('wrong'), {statusCode:403});
    await link('old-password');
    assert.equal((await social(tx=>tx.findDirectCustomer())).user.email_verification_status,null);
    identity.emailEvidence = 'google-authoritative';
    identity.email = 'other@example.test';
    assert.equal((await social(tx=>tx.findDirectCustomer())).user.email_verification_status,null);
    identity.email = 'ONE@example.test';
    await social(tx=>tx.findDirectCustomer());
    assert.equal((await db.query('SELECT email_verification_status FROM public.users WHERE id=$1',[a])).rows[0].email_verification_status,'verified');
    const friends = require('../src/modules/customer-identity/repositories/friendRepository');
    const { createRecovery } = require('../src/modules/customer-identity/services/passwordRecovery');
    const mail = [];
    const service = createRecovery(db, async (_, token) => mail.push(token));
    const email = 'one@example.test';
    await db.query("INSERT INTO public.user_auth_providers(user_id,provider,provider_user_id) VALUES($1,'GOOGLE','legacy')",[c]);
    await db.query("INSERT INTO public.user_auth_providers(user_id,provider,provider_user_id) VALUES($1,'GOOGLE','only')",[b]);
    const failing = createRecovery(db, async () => { throw Error('unavailable'); });
    await assert.rejects(failing.request(email), /delivery unavailable/);
    assert.equal((await db.query('SELECT 1 FROM public.customer_password_resets')).rowCount,0);
    for (const status of ['SUSPENDED','DEACTIVATED']) {
      await db.query('UPDATE public.users SET account_status=$1 WHERE id=$2',[status,a]);
      await service.request(email);
    }
    await db.query("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1",[a]);
    await Promise.all([service.request(email), service.request(email)]);
    const old = jwt.sign({ userId:a, userType:'CUSTOMER' },process.env.JWT_SECRET);
    await auth.getMe('Bearer '+old);
    for (const address of ['none@example.test','two@example.test','three@example.test','staff@example.test',email,email]) await service.request(address);
    assert.equal(mail.length, 1);
    const reset = token => service.reset({ token, password:'new-password', confirmPassword:'new-password' });
    const stored = await db.query('SELECT token_hash FROM public.customer_password_resets');
    assert.equal(stored.rows[0].token_hash, require('crypto').createHash('sha256').update(mail[0]).digest('hex'));
    await db.query("UPDATE public.customer_password_resets SET expires_at=now(),issued_at=now()-interval '20 minutes'");
    assert.equal(await reset(mail[0]),false);
    assert.equal(await reset('x'.repeat(43)),false);
    await service.request(email);
    assert.equal((await Promise.all([reset(mail[1]),reset(mail[1])])).filter(Boolean).length,1);
    assert.equal(await reset(mail[1]),false);
    assert.equal((await db.query("SELECT 1 FROM public.user_auth_providers WHERE user_id=$1 AND provider='GOOGLE' AND provider_user_id='fixture'",[a])).rowCount,1);
    await assert.rejects(auth.getMe('Bearer '+old), { statusCode:401 });
    const middleware = require('../src/modules/customer-identity/middleware/customerAuth');
    const authorize = async token => {
      let status;
      await middleware({ headers: { authorization: 'Bearer '+token } },
        { status(s) { status=s;return this; }, json() {} }, err => { if(err)throw err;status=200; });
      return status;
    };
    assert.equal(await authorize(old),401);
    await assert.rejects(auth.login({email,password:'old-password'}), {statusCode:401});
    const session = await auth.login({email,password:'new-password'});
    assert.equal(await authorize(session.token),200);
    assert.equal((await auth.getMe('Bearer '+session.token)).id,a);
    assert.equal((await friends.searchCustomers(a,'%')).length,0);
    const [found] = await friends.searchCustomers(a,'Test Two');
    assert.equal(found.customer_id,b);
    assert.equal(Object.hasOwn(found,'phone'),false);
    await assert.rejects(friends.sendRequest(a,a), {statusCode:400});
    const requests = await Promise.allSettled([friends.sendRequest(a,b),friends.sendRequest(b,a)]);
    const request = requests.find(r=>r.status==='fulfilled').value;
    assert.equal(requests.find(r=>r.status==='rejected').reason.statusCode,409);
    const { request_id:id,sender_customer_id:sender,receiver_customer_id:receiver } = request;
    for (const [actor,action] of [[sender,'accept'],[receiver,'cancel'],[c,'reject']])
      await assert.rejects(friends.transitionRequest(actor,id,action),{statusCode:404});
    await friends.transitionRequest(receiver,id,'accept');
    assert.equal((await friends.listFriends(sender)).length,1);
    await assert.rejects(friends.transitionRequest(c,id,'remove'),{statusCode:404});
    await friends.transitionRequest(sender,id,'remove');
    for(const action of ['reject','cancel']) {
      const next = await friends.sendRequest(a,b);
      assert.equal((await friends.listRequests(b,'received')).length,1);
      await friends.transitionRequest(action==='reject'?b:a,next.request_id,action);
      assert.equal((await friends.listRequests(a,'sent')).length,0);
    }
  } finally {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
  }
});
