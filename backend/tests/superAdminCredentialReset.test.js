const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { canResetCredentials, requireSuperAdminReset } = require('../src/modules/staff/services/credentialResetPolicy');
const { createScopedRecovery } = require('../src/modules/customer-identity/services/scopedPasswordRecovery');

test('reset access requires the literal SUPER_ADMIN role and effective security grant', () => {
  const granted = new Set(['admin.security.manage']);
  for (const role of ['ADMIN','SYSTEM_ADMIN','CAFE_STAFF','CAFE_OPERATOR','INVENTORY_OPERATOR','CUSTOMER',undefined]) {
    assert.equal(canResetCredentials({ role }, granted), false);
    let status;
    const res = { status(code) { status = code; return this; }, json() {} };
    requireSuperAdminReset({ user: { role }, adminPermissions: granted }, res, () => assert.fail('Unauthorized next'));
    assert.equal(status,403);
  }
  assert.equal(canResetCredentials({ role: 'SUPER_ADMIN' }, new Set()), false);
  assert.equal(canResetCredentials({ role: 'SUPER_ADMIN' }, granted), true);
  let passed = false;
  requireSuperAdminReset({ user: { role: 'SUPER_ADMIN' }, adminPermissions: granted }, {}, () => { passed = true; });
  assert.equal(passed,true);
});

test('Admin recovery sends the raw token only to the registered address; SQL sees its digest and actor', async () => {
  const calls = [];
  const account = { id: randomUUID(), email: 'fixture@example.invalid' };
  const actor = { id: randomUUID(), role: 'SUPER_ADMIN' };
  let sent;
  const pool = { async query(sql,args) {
    calls.push({ sql,args });
    if (sql.includes('bool_and')) return { rows: [{ available: true }] };
    if (sql.includes('recovery_issue')) return { rows: [{ outcome:'issued',recipient:account.email }] };
    assert.fail('Unexpected SQL');
  } };
  const recovery = createScopedRecovery(pool, async (address,token) => { sent = { address,token }; });
  assert.equal(await recovery.available(),true);
  const input = { reason:'Credential recovery', version:'fixture-version' };
  await assert.rejects(recovery.requestByAdmin({ ...actor,role:'SYSTEM_ADMIN' },account,input));
  assert.equal(await recovery.requestByAdmin(actor,account,input),'accepted');
  assert.equal(sent.address,account.email);
  assert.match(sent.token,/^[\w-]{43}$/);
  assert.deepEqual(calls.at(-1).args,[account.email,account.id,actor.id,input.version,input.reason,
    createHash('sha256').update(sent.token).digest('hex')]);
  assert.ok(!JSON.stringify(calls).includes(sent.token));
});

test('disabled delivery and test recipient restrict recovery; cooldown cannot send an email', async () => {
  const account = { id: randomUUID(), email:'fixture@example.invalid' };
  const actor = { id:randomUUID(),role:'SUPER_ADMIN' };
  const input = { reason:'Credential recovery',version:'fixture-version' };
  const failPool = { query() { assert.fail('Unexpected database access'); } };
  const disabled = createScopedRecovery(failPool,null);
  assert.equal(await disabled.available(),false);
  await assert.rejects(disabled.requestByAdmin(actor,account,input));
  const blocked = createScopedRecovery(failPool,() => assert.fail('Unexpected delivery'),'other@example.invalid');
  assert.equal(await blocked.requestByAdmin(actor,account,input),'ineligible');
  const cooldown = createScopedRecovery({ query:async () => ({ rows:[{ outcome:'cooldown' }] }) },
    () => assert.fail('Unexpected delivery'));
  assert.equal(await cooldown.requestByAdmin(actor,account,input),'cooldown');
});

test('failed delivery discards only that issuance digest', async () => {
  const calls = [];
  const pool = { async query(sql,args) {
    calls.push({sql,args});
    if (sql.includes('recovery_issue')) return {rows:[{outcome:'issued',recipient:'fixture@example.invalid'}]};
    return { rows:[] };
  } };
  const recovery = createScopedRecovery(pool,async () => { throw new Error('fixture failure'); });
  await assert.rejects(recovery.request('fixture@example.invalid'),/Reset delivery unavailable/);
  assert.match(calls[1].sql,/recovery_discard/);
  assert.deepEqual(calls[1].args,[calls[0].args[5]]);
});

test('redemption checks the digest, preserves customer password validation and delegates atomic consumption', async () => {
  const token = randomBytes(32).toString('base64url');
  const expected = createHash('sha256').update(token).digest('hex');
  const calls = [];
  let valid = true;
  const pool = { async query(sql,args) {
    calls.push({sql,args});
    if (sql.includes('recovery_valid')) return {rows:[{valid}]};
    assert.match(sql,/recovery_complete/);
    assert.deepEqual(args,[expected,'fixture-verifier']);
    const done = valid;
    valid = false;
    return {rows:[{done}]};
  } };
  const recovery = createScopedRecovery(pool,()=>{},undefined,{hashCredential:async value => {
    assert.equal(value,'fixture-long-password'); return 'fixture-verifier';
  }});
  const payload = {token,password:'fixture-long-password',confirmPassword:'fixture-long-password'};
  assert.equal(await recovery.reset({...payload,confirmPassword:'mismatch'}),false);
  assert.equal(await recovery.reset({...payload,password:'short',confirmPassword:'short'}),false);
  assert.equal(calls.length,0);
  assert.equal(await recovery.reset(payload),true);
  assert.equal(await recovery.reset(payload),false);
  assert.equal(calls.length,3);
  assert.ok(!JSON.stringify(calls).includes(token));
});
