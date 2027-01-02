const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { passwordIssue, administratorSetupFields, administratorPasswordChangeFields } =
  require('../src/modules/staff/services/administratorPasswordPolicy');
const { passwordIssue: staffIssue } = require('../src/modules/staff/services/operationalStaffPassword');
const { createAdministratorSelfPassword, routine } = require('../src/modules/staff/services/administratorSelfPassword');

const currentPassword = 'Fixture-before-2027!';
const newPassword = 'T7!Qw4#n';
const body = { currentPassword, newPassword, confirmation: newPassword };
const actor = randomUUID(), sid = randomUUID(), proof = randomUUID();
const code = 'a'.repeat(43);

test('Admin setup and change accept eight characters; reject seven and preserve other safeguards', () => {
  for (const password of ['Abcd!23', 'a'.repeat(8), 'one\u0000two-long-password', '😀'.repeat(19) + 'abc']) {
    assert.ok(passwordIssue(password, password));
    assert.throws(() => administratorSetupFields({ code, password, confirmation: password }), { status: 400 });
    assert.throws(() => administratorPasswordChangeFields({ ...body, newPassword: password, confirmation: password }), { status: 400 });
  }
  assert.equal(staffIssue('Abcd!234', 'Abcd!234'), null);
  assert.equal(passwordIssue('Abcd!234', 'Abcd!234'), null);
  assert.equal(passwordIssue(newPassword, newPassword), null);
  assert.deepEqual(administratorSetupFields({ code, password: newPassword, confirmation: newPassword }), { code, password: newPassword });
  assert.throws(() => administratorPasswordChangeFields({ ...body, confirmation: 'mismatch' }), { status: 400 });
  assert.throws(() => administratorPasswordChangeFields({ ...body, target: randomUUID() }), { status: 400 });
  assert.throws(() => administratorPasswordChangeFields({ ...body, newPassword: currentPassword, confirmation: currentPassword }), { status: 400 });
});

async function fixture({ enabled = true, allowedProof = proof, changed = true } = {}) {
  const oldHash = await bcrypt.hash(currentPassword, 4);
  const calls = [];
  const service = createAdministratorSelfPassword({
    pool: { async query(query, args) {
      calls.push({ query, args });
      if (query.includes('to_regprocedure')) return { rows: [{ enabled }] };
      if (query.includes('setup_authorize')) return { rows: [{ proof: allowedProof }] };
      if (query.includes('change_own_password')) return { rows: [{ changed }] };
      assert.fail('Unexpected SQL');
    }},
    readPool: { async query(query, args) {
      calls.push({ query, args });
      assert.deepEqual(args, [actor]);
      assert.match(query, /r.code='SUPER_ADMIN'/);
      return { rows: [{ verifier: oldHash }] };
    }},
    limitPasswordWork: work => work(),
  });
  return { service, calls, oldHash };
}

test('verified current password binds a single-use proof to the own-account replacement hash', async () => {
  const { service, calls, oldHash } = await fixture();
  await service.change(actor, sid, body);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0].args, [routine]);
  const [, , authorization, mutation] = calls;
  const [, , , verifier] = mutation.args;
  assert.deepEqual(mutation.args.slice(0, 3), [actor, sid, proof]);
  assert.match(verifier, /^\$2[aby]\$10\$/);
  assert.equal(await bcrypt.compare(newPassword, verifier), true);
  assert.equal(await bcrypt.compare(currentPassword, verifier), false);
  assert.deepEqual(authorization.args, [actor, sid, oldHash, {
    operation: 'change-own-password', verifierDigest: createHash('sha256').update(verifier).digest('hex'),
  }]);
  const serialized = JSON.stringify(calls);
  assert.ok(!serialized.includes(currentPassword) && !serialized.includes(newPassword));
});

test('wrong credential, missing session, extra target or disabled migration cannot mutate password', async () => {
  const { service, calls } = await fixture();
  await assert.rejects(service.change(actor, undefined, body), { status: 403 });
  await assert.rejects(service.change(actor, sid, { ...body, userId: randomUUID() }), { status: 400 });
  assert.equal(calls.length, 0);
  await assert.rejects(service.change(actor, sid, { ...body, currentPassword: 'not-the-current-password' }), { status: 400 });
  assert.equal(calls.length, 2);
  const disabled = await fixture({ enabled: false });
  await assert.rejects(disabled.service.change(actor, sid, body), { status: 503 });
  assert.equal(disabled.calls.length, 1);
});

test('stale or revoked authority prevents successful completion', async () => {
  const refused = await fixture({ allowedProof: null });
  await assert.rejects(refused.service.change(actor, sid, body), { status: 409 });
  assert.equal(refused.calls.length, 3);
  const stale = await fixture({ changed: false });
  await assert.rejects(stale.service.change(actor, sid, body), { status: 409 });
  assert.equal(stale.calls.length, 4);
});
