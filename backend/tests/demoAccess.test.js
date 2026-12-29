const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomInt } = require('node:crypto');
const { createAccess } = require('../src/modules/booking/access/demoAccess');
const { customerBooking } = require('../src/modules/booking/services/customerOptions');

test('ordinary booking and payment envelopes cannot carry credentials', () => {
  const secret = String(randomInt(100000, 1000000));
  const payment = { status: 'COMPLETED', passcode: secret, access_passcode: secret, passcode_hash: secret };
  const result = customerBooking({ ...payment, booking: payment });
  assert.deepEqual(Object.keys(result).sort(), ['booking', 'status']);
  assert.deepEqual(Object.keys(result.booking), ['status']);
});

function fixture(overrides = {}) {
  const now = Date.parse('2026-12-27T10:00:00+05:30');
  const b = { id: randomUUID(), pod_id: randomUUID(), pod_name: 'Test pod', server_now: now,
    start_time: now, end_time: now + 60000, passcode_valid_from: now, passcode_valid_until: now + 60000,
    booking_type: 'SOLO', is_organizer: true, payment_status: 'COMPLETED', status: 'CONFIRMED',
    passcode_status: 'ACTIVE', access_passcode: String(randomInt(100000, 1000000)), ...overrides };
  const repository = {
    getCustomerProfileId: user => user,
    findBookingById: (id, customer, access) => access && customer !== 'stranger' ? b : null,
  };
  const handlers = createAccess(repository, 3000);
  const call = async (method, body = {}, user = 'owner') => {
    const res = { code: 200, set() {}, status(code) { this.code = code; return this; },
      json(response) { this.response = response; } };
    await handlers[method]({ user: { id: user }, params: { bookingId: b.id },
      body: { podId: b.pod_id, passcode: b.access_passcode, ...body } }, res);
    return { code: res.code, ...res.response };
  };
  return { b, call, repository };
}

for (const [name, changes, expected] of [
  ['future', { passcode_valid_from: '2026-12-27T10:00:30+05:30' }, 'NOT_YET'],
  ['expired', { passcode_valid_until: '2026-12-27T10:00:00+05:30' }, 'EXPIRED'],
  ['cancelled', { status: 'CANCELLED' }, 'CANCELLED'],
  ['unpaid', { payment_status: 'PENDING' }, 'PAYMENT_PENDING'],
  ['revoked', { passcode_status: 'REVOKED' }, 'ACCESS_DENIED'],
  ['removed participant', { booking_type: 'SHARED', participant_status: 'REMOVED', viewer_payment_status: 'SUCCESS' }, 'ACCESS_DENIED'],
  ['missing start', { passcode_valid_from: null }, 'ACCESS_DENIED'],
  ['wrong owner', { is_organizer: false }, 'ACCESS_DENIED'],
]) test(name, async () => {
  const { call } = fixture(changes);
  const { data } = await call('read');
  assert.equal(data.state, expected);
  assert.equal('passcode' in data, false);
  assert.equal((await call('request')).data.result, 'ACCESS_DENIED');
});

test('paid group access, shared lock state, no extension, history isolation and automatic relock', async () => {
  const { call, b } = fixture({ booking_type: 'SHARED', participant_status: 'PAID', viewer_payment_status: 'SUCCESS' });
  assert.equal((await call('read')).data.state, 'ACTIVE');
  const { data } = await call('request');
  assert.equal(data.result, 'ACCESS_GRANTED');
  assert.equal((await call('read', {}, 'participant')).data.until, data.until);
  assert.equal((await call('request')).data.reason, 'ALREADY_UNLOCKED');
  assert.deepEqual((await call('history', {}, 'participant')).data, []);
  const history = (await call('history')).data;
  assert.equal(history.length, 2);
  assert.ok(history.every(row => row.demo && !('passcode' in row)));
  b.server_now = data.until;
  assert.equal((await call('read')).data.until, 0);
  b.server_now = b.end_time;
  assert.equal((await call('read')).data.state, 'EXPIRED');
});

test('wrong pod, invalid pass, stranger and transient failure followed by retry', async () => {
  const { call, repository } = fixture();
  assert.equal((await call('request', { podId: randomUUID() })).data.reason, 'WRONG_POD');
  assert.equal((await call('request', { passcode: 'invalid' })).data.reason, 'INVALID_PASS');
  assert.equal((await call('read', {}, 'stranger')).code, 403);
  const read = repository.findBookingById;
  repository.findBookingById = () => { throw new Error('private'); };
  assert.equal((await call('request')).code, 503);
  repository.findBookingById = read;
  assert.equal((await call('request')).data.result, 'ACCESS_GRANTED');
});
