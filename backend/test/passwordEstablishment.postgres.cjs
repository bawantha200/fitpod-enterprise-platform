// Explicit opt-in. All fixture data and replay records are session-local.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { Client } = require('pg');
const express = require('express');
const { readTestDatabase } = require('../scripts/android-dev-test-database.cjs');

test('Google password establishment with isolated signed identities and temporary tables', async t => {
  const target = readTestDatabase(require('dotenv').parse(require('fs').readFileSync(__dirname + '/../.env')));
  assert.equal(target.endpoint, 'ep-broad-math-aopbqy5h');
  const client = new Client({ ...target.options, connectionTimeoutMillis: 30000 });
  await client.connect();
  t.after(() => client.end());
  const check = await client.query("SELECT current_setting('neon.branch_id') branch,current_database() db");
  assert.deepEqual(check.rows[0], {branch:'br-empty-thunder-aomginpm', db:'fitpod_db'});
  await client.query('SET search_path TO pg_temp,pg_catalog');
  for (const table of ['users','customer_profiles','user_auth_providers','revoked_auth_sessions',
    'direct_social_google_challenges','direct_social_consumed_credentials','customer_password_resets']) {
    await client.query('CREATE TEMP TABLE ' + table + ' (LIKE public.' + table + ' INCLUDING DEFAULTS INCLUDING INDEXES)');
  }
  let queue = Promise.resolve();
  const query = (sql, args) => {
    const work = queue.then(() => client.query(sql.replaceAll('public.', 'pg_temp.'), args));
    queue = work.catch(() => {});
    return work;
  };
  const db = {query, connect:async () => ({query, release() {}})};
  require.cache[require.resolve('../src/shared/db/db')] = {loaded:true,exports:db};
  process.env.JWT_SECRET = randomUUID();
  const { createPasswordEstablishment } = require('../src/modules/customer-identity/services/passwordEstablishment');
  const { createDirectSocialComposition } = require('../src/modules/customer-identity/services/directSocialComposition');
  const { createRecovery } = require('../src/modules/customer-identity/services/passwordRecovery');
  const { issueCustomerSession } = require('../src/modules/customer-identity/services/customerSession');
  const auth = require('../src/modules/customer-identity/services/authService');
  const jose = await import('jose');
  const keys = await jose.generateKeyPair('RS256');
  const aud = 'fixture.apps.googleusercontent.com';
  const email = 'setup@example.test';
  const id = randomUUID(), other = randomUUID();
  const old = randomUUID(), next = randomUUID();
  await query(`INSERT INTO users(id,name,email,user_type,account_status,password_hash) VALUES
    ($1,'Legacy',$3,'CUSTOMER','ACTIVE',$4),($2,'Google only','other@example.test','CUSTOMER','ACTIVE',null)`,
    [id,other,email,await require('bcryptjs').hash(old,4)]);
  await query('INSERT INTO customer_profiles(user_id) VALUES ($1),($2)',[id,other]);
  await query(`INSERT INTO user_auth_providers(user_id,provider,provider_user_id,direct_issuer) VALUES
    ($1,'GOOGLE','subject','https://accounts.google.com'),($2,'GOOGLE','other','https://accounts.google.com')`,[id,other]);
  const session = userId => issueCustomerSession({id:userId,user_type:'CUSTOMER'},{}).token;
  const first = session(id), second = session(id), foreign = session(other);
  let offset = 0;
  const app = express();
  app.set('trust proxy','loopback');
  app.locals.passwordEstablishment = createPasswordEstablishment(db,aud,{ googleKeySet:keys.publicKey, now:()=>Date.now()+offset });
  app.use(express.json(),require('../src/modules/customer-identity/routes/profileRoutes'));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{ server.closeAllConnections(); server.close(); });
  const host = '127.0.0.1:' + server.address().port;
  async function call(action, body, token = first) {
    const r = await fetch('http://' + host + (action ? '/password/setup/' + action : '/'), {
      method:action ? 'POST' : 'GET', headers:{'Content-Type':'application/json','X-Forwarded-Proto':'https',
        Origin:'https://' + host, Authorization:'Bearer ' + token}, body:JSON.stringify(body)
    });
    return {status:r.status, data:(await r.json()).data};
  }
  const profile = async token => (await call('',undefined,token)).data;
  const issue = async () => (await call('nonce',{})).data;
  async function signed(challenge, overrides = {}) {
    const time = Math.floor(Date.now()/1000);
    const idToken = await new jose.SignJWT({iss:'https://accounts.google.com',aud,sub:'subject',nonce:challenge.nonce,
      email,email_verified:true,iat:time-1,exp:time+300,...overrides})
      .setProtectedHeader({alg:'RS256'}).sign(keys.privateKey);
    return {idToken, nonceProof:challenge.nonceProof};
  }
  assert.equal((await call('nonce',{},'invalid')).status,401);
  for (const token of [first,foreign]) {
    const p = await profile(token);
    assert.equal(p.canSetPassword,true);
    assert.equal(p.canChangePassword,false);
    assert.deepEqual(p.signInMethods,['Google']);
  }
  let sent = 0;
  const recovery = createRecovery(db,async () => {sent++;});
  await recovery.request(email);
  assert.equal(sent,0);
  const service = app.locals.passwordEstablishment;
  const local = {id,version:null,tokenHash:'fixture',expires:Date.now()+600000};
  for (const bad of [{sub:'other'},{email_verified:false},{email:'wrong@example.test'},{iss:'invalid'},
    {aud:'wrong'},{exp:Math.floor(Date.now()/1000)-1},{nonce:'z'.repeat(43)}]) {
    const proof = await signed(await service.nonce(local),bad);
    await assert.rejects(service.verify(local,proof),e=>[401,403].includes(e.statusCode));
  }
  const stale = await service.verify(local,await signed(await service.nonce(local)));
  offset = 121000;
  const passwords = {newPassword:next,confirmation:next};
  await assert.rejects(service.complete(local,{...passwords,authorization:stale.authorization}),{statusCode:403});
  offset = 0;
  const proof = await signed(await issue());
  assert.equal((await call('verify',proof,foreign)).status,403);
  const verified = await call('verify',proof);
  assert.equal(verified.status,200);
  assert.equal((await call('verify',proof)).status,403);
  const body = {...passwords,authorization:verified.data.authorization};
  assert.equal((await call('complete',body,foreign)).status,403);
  assert.equal((await call('complete',body,second)).status,403);
  for (const bad of [{confirmation:'wrong'},{newPassword:'short',confirmation:'short'},
    {newPassword:'a'.repeat(73),confirmation:'a'.repeat(73)}]) {
    await assert.rejects(service.complete(local,{...body,...bad}),{statusCode:400});
  }
  const competing = await service.verify(local,await signed(await service.nonce(local)));
  const outcomes = await Promise.all([call('complete',body),call('complete',body)]);
  assert.equal(outcomes.filter(r=>r.status===200).length,1);
  assert.ok(outcomes.some(r=>[401,403].includes(r.status)));
  await assert.rejects(service.complete(local,{...passwords,authorization:competing.authorization}),{statusCode:403});
  assert.equal((await call('',undefined,first)).status,401);
  assert.equal((await call('',undefined,second)).status,401);
  await assert.rejects(auth.login({email,password:old,customerOnly:true}),{statusCode:401});
  const logged = await auth.login({email,password:next,customerOnly:true});
  assert.equal(logged.user.id,id);
  const p = await profile(logged.token);
  assert.equal(p.canChangePassword,true);
  assert.equal(p.canSetPassword,false);
  const google = createDirectSocialComposition(db,{DIRECT_SOCIAL_AUTH_ENABLED:'true',GOOGLE_WEB_CLIENT_ID:aud},keys.publicKey).googleWeb;
  const again = await google.socialLogin('GOOGLE',await signed(await google.issueGoogleNonce()));
  assert.equal(again.user.id,id);
  assert.equal((await profile(again.token)).id,id);
  assert.equal((await profile(foreign)).canSetPassword,true);
  await recovery.request(email);
  assert.equal(sent,1);
  const otherSession = {id:other,version:null,tokenHash:'other',expires:Date.now()+600000};
  const otherEmail = 'other@example.test';
  const credentials = await signed(await service.nonce(otherSession), {sub:'other',email:otherEmail});
  const proofOnly = await service.verify(otherSession,credentials);
  const fresh = randomUUID();
  await service.complete(otherSession,{authorization:proofOnly.authorization,newPassword:fresh,confirmation:fresh});
  assert.equal((await auth.login({email:otherEmail,password:fresh,customerOnly:true})).user.id,other);
  assert.equal((await call('',undefined,foreign)).status,401);
  assert.equal((await query('SELECT count(*) AS n FROM user_auth_providers')).rows[0].n,'2');
});
