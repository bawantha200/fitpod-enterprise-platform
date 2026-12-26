const isolation = require('./trackBIsolation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const mount = require('../src/modules/customer-identity/routes/passwordRecovery');
const { delivery } = require('../src/modules/customer-identity/services/passwordRecovery');

test('recovery is opt-in, uses a fixed origin and places the token in a fragment', async t => {
  assert.equal(delivery({}), null);
  const env = { FITPOD_PASSWORD_RECOVERY: 'true', FITPOD_EMAIL_PROVIDER:'brevo', BREVO_API_KEY:'fixture-key', FITPOD_RESET_FROM_NAME:'FitPod Security', FITPOD_RESET_FROM:'fixture@example.test',
    FITPOD_RESET_ORIGIN:'https://fitpod.example.test' };
  assert.equal(delivery({ ...env, FITPOD_RESET_ORIGIN:'http://example.test' }),null);
  for (const origin of ['https://example.test/', 'https://user@host', 'https://localhost:99999', 'https://example.test?x']) {
    assert.equal(delivery({...env,FITPOD_RESET_ORIGIN:origin}), null);
  }
  assert.equal(delivery({...env,FITPOD_RESET_FROM:'a@example.com\\nb@example.com'}),null);
  const token = 'a'.repeat(43);
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url,'https://api.brevo.com/v3/smtp/email');
    assert.equal(options.redirect,'error');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.to,[{email:'recipient@example.test'}]);
    assert.deepEqual(body.sender,{name:'FitPod Security',email:env.FITPOD_RESET_FROM});
    assert.equal(options.headers['api-key'],'fixture-key');
    const link = env.FITPOD_RESET_ORIGIN+'/reset-password#'+token;
    for (const version of [body.textContent,body.htmlContent]) {
      assert.ok(version.includes(link));
      assert.match(version,/15 minutes/);
      assert.doesNotMatch(version,/fixture-key|<img|<script/);
    }
    assert.doesNotMatch(body.htmlContent, /href=|<a\s/i);
    return { status:201, json:async () => ({messageId:'fixture'}) };
  });
  await delivery(env)('recipient@example.test',token);
});

test('provider failure rejects without exposing the response', async t => {
  const send = delivery({ FITPOD_PASSWORD_RECOVERY:'true', FITPOD_EMAIL_PROVIDER:'brevo', BREVO_API_KEY:'fixture-key', FITPOD_RESET_FROM_NAME:'FitPod Security',
    FITPOD_RESET_FROM:'fixture@example.test', FITPOD_RESET_ORIGIN:'https://fitpod.example.test' });
  let status = 401;
  const mock = t.mock.method(global,'fetch',async () => {
    if (!status) throw Error('private provider error');
    return {status,headers:new Headers()};
  });
  const attempt = () => send('recipient@example.test','a'.repeat(43));
  await assert.rejects(attempt(), /access denied/);
  status = 400;
  await assert.rejects(attempt(), /request rejected/);
  status = 0;
  await assert.rejects(attempt(), /unavailable/);
  status = 500;
  await assert.rejects(send('recipient@example.test','a'.repeat(43)), /^Error: Delivery failed$/);
  status = 429;
  await assert.rejects(attempt(), /rate limited/);
  await assert.rejects(attempt(), /rate limited/);
  assert.equal(mock.mock.callCount(),5);
});

test('forgot responses are uniform, requests and reset attempts separately limited', async t => {
  const app = express();
  app.use(express.json());
  let delivered = 0;
  isolation.setFakePool({ async query(sql, args) {
    if (sql.includes('INSERT')) return {rowCount:1};
    return {rows: args[0] === 'known@example.test' ? [{ id:'fixture',email:args[0],password_hash:'$2b$10$'+'a'.repeat(53) }] : []};
  } });
  mount(app, async () => { delivered++; });
  const server = app.listen(0, '127.0.0.1');
  await once(server,'listening');
  const {port} = server.address();
  isolation.allowPort(port);
  t.after(() => { isolation.revokePort(port);server.closeAllConnections();server.close(); });
  const post = async (route, body) => {
    const response = await fetch('http://127.0.0.1:'+port+'/'+route+'-password', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    });
    return [response.status,await response.text()];
  };
  const known = await post('forgot',{email:'known@example.test'});
  assert.equal(known[0],202);
  for(let i=0;i<5;i++) assert.deepEqual(await post('forgot',{email:'missing@example.test'}), known);
  assert.equal(delivered,1);
  assert.equal((await post('forgot',{}))[0],429);
  for(let i=0;i<12;i++) assert.equal((await post('reset',{token:'invalid'}))[0],400);
  assert.equal((await post('reset',{}))[0],429);
});

test('test sender requires local test branch and a single approved mailbox', async t => {
  const config = { FITPOD_PASSWORD_RECOVERY:'true', FITPOD_EMAIL_PROVIDER:'brevo', BREVO_API_KEY:'fixture-key', FITPOD_RESET_FROM_NAME:'FitPod Security',
    FITPOD_RESET_FROM:'security@example.test', FITPOD_RESET_ORIGIN:'https://localhost:5173',
    FITPOD_RESET_TEST_RECIPIENT:'approved@example.test', DATABASE_NEON_BRANCH_ID:'br-empty-thunder-aomginpm' };
  for (const override of [{ NODE_ENV:'production' }, { FITPOD_RESET_TEST_RECIPIENT:'' },
    { DATABASE_NEON_BRANCH_ID:'other' }, { FITPOD_RESET_ORIGIN:'https://example.test' }]) {
    assert.equal(delivery({...config,...override}),null);
  }
  const send = delivery(config);
  const fetch = t.mock.method(global,'fetch',async () => ({status:201,json:async () => ({messageId:'fixture'})}));
  await assert.rejects(send('other@example.test','x'.repeat(43)), /not approved/);
  assert.equal(fetch.mock.callCount(),0);
  await send(config.FITPOD_RESET_TEST_RECIPIENT,'x'.repeat(43));
  assert.equal(fetch.mock.callCount(),1);
});

test('profile requires the owner, waits for provider and handles cooldown and failure', async t => {
  const app = express();
  app.use(express.json());
  let calls = 0;
  let cooldown = false;
  isolation.setFakePool({ async query(sql, args) {
    if (sql.includes('revoked_auth_sessions') || sql.includes('DELETE')) return {rowCount:0};
    if (sql.includes('session_version')) return {rowCount:1,rows:[{id:'owner'}]};
    if (sql.includes('INSERT')) return {rowCount:cooldown ? 0 : 1};
    return {rows:[{id:args[0].split('@')[0],email:args[0],password_hash:'$2b$10$'+'a'.repeat(53)}]};
  } });
  mount(app,async () => { if (++calls === 2) throw Error('provider'); });
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const {port} = server.address();
  isolation.allowPort(port);
  t.after(() => { isolation.revokePort(port);server.closeAllConnections();server.close(); });
  const jwt = require('jsonwebtoken').sign({userId:'owner',userType:'CUSTOMER'},process.env.JWT_SECRET);
  const post = (name, token = jwt) => fetch('http://127.0.0.1:'+port+'/forgot-password',{
    method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({profile:true,email:name+'@example.test'}),
  });
  assert.equal((await post('owner','invalid')).status,401);
  assert.equal((await post('other')).status,503);
  assert.equal(calls,0);
  assert.equal((await post('owner')).status,202);
  cooldown = true;
  assert.equal((await post('owner')).status,429);
  cooldown = false;
  assert.equal((await post('owner')).status,503);
  assert.equal(calls,2);
});

test('only the configured integrated-test login preserves an exact plus address', async t => {
  const app = express();
  const email = 'fixture+reset@gmail.com';
  const original = 'fixture@gmail.com';
  const originalPassword = require('node:crypto').randomUUID();
  const originalHash = await require('bcryptjs').hash(originalPassword, 4);
  const password = 'fixture-password';
  const password_hash = await require('bcryptjs').hash(password, 4);
  const lookups = [];
  isolation.setFakePool({ async query(sql, params) {
    if (sql.includes('FROM customer_profiles')) return { rows:[{id:'profile'}] };
    if (sql.includes('SET customer_password_confirmed=true')) return {rowCount:1};
    lookups.push(params[0]);
    const address = params[0];
    return {rows:[email, original].includes(address) ? [{
      id:address === original ? 'original' : 'fixture', email:address, user_type:'CUSTOMER',
      account_status:'ACTIVE', password_hash:address === original ? originalHash : password_hash,
      password_confirmed:'false'
    }] : []};
  } });
  app.locals.customerAuthOnly = true;
  app.locals.recoveryTestMailbox = email;
  app.use(express.json());
  app.use(require('../src/modules/customer-identity/routes/authRoutes'));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const {port} = server.address();
  isolation.allowPort(port);
  t.after(() => { isolation.revokePort(port);server.closeAllConnections();server.close(); });
  const login = async (address = email, secret = password) => (await fetch('http://127.0.0.1:'+port+'/login',{
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:address,password:secret})
  })).status;
  assert.equal(await login(),200);
  assert.equal(await login(original, originalPassword),200);
  assert.equal(await login(original, password),401);
  delete app.locals.recoveryTestMailbox;
  assert.equal(await login(),401);
  assert.equal(await login(original, originalPassword),200);
  assert.deepEqual(lookups,[email,original,original,original,original]);
});
