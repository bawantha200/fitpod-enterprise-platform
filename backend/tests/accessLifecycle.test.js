'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomInt } = require('node:crypto');
const { createProvider, requireProvider } = require('../src/modules/booking/access/smartLockProvider');
const { createLifecycle } = require('../src/modules/booking/access/accessLifecycle');

function setup(t, options = {}) {
  const old = { NODE_ENV: process.env.NODE_ENV, FITPOD_ACCESS_MOCK_ENABLED: process.env.FITPOD_ACCESS_MOCK_ENABLED };
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.NODE_ENV = 'test';
  process.env.FITPOD_ACCESS_MOCK_ENABLED = 'true';
  let now = 1000;
  const clock = () => now;
  const code = '0' + randomInt(100000, 1000000);
  const b = { id: 'mock:booking', pod_id: 'mock:pod', tuya_device_id: 'mock:device',
    booking_type: 'SOLO', is_organizer: true, status: 'CONFIRMED', payment_status: 'COMPLETED',
    start_time: 900, end_time: 6000, passcode_valid_from: 1000, passcode_valid_until: 5000,
    passcode_status: 'ACTIVE', access_passcode: code };
  const config = { provider: 'mock', isolated: true, clock, relockMs: 100,
    capabilities: { digits: code.length, numeric: true, scheduled: true, revocable: true, confirmation: true },
    ...options };
  const p = createProvider(config);
  const make = (provider = p, booking = b) => createLifecycle({ provider, booking, clock });
  const req = { booking: b.id, device: b.tuya_device_id, start: 1000, end: 5000,
    generation: 1, code, operationKey: randomUUID() };
  return { config, b, p, make, req, life: make(), time: n => { now = n; } };
}

test('fail closed on absent opt-in, production, unknown providers and incomplete capabilities', t => {
  const { config, make, b, p } = setup(t);
  assert.throws(() => requireProvider({}), /INVALID_PROVIDER/);
  for (const patch of [{ provider: 'tuya' }, { isolated: false }, { capabilities: {} },
    { capabilities: { ...config.capabilities, confirmation: false } }, { clock: null }]) {
    assert.throws(() => createProvider({ ...config, ...patch }));
  }
  assert.throws(() => make(p, { ...b, id: randomUUID() }));
  assert.throws(() => make(p, { ...b, tuya_device_id: null }));
  for (const flag of ['TRUE', 'false', '']) {
    process.env.FITPOD_ACCESS_MOCK_ENABLED = flag;
    assert.throws(() => createProvider(config));
  }
  delete process.env.FITPOD_ACCESS_MOCK_ENABLED;
  assert.throws(() => createProvider(config));
  process.env.FITPOD_ACCESS_MOCK_ENABLED = 'true';
  process.env.NODE_ENV = 'production';
  assert.throws(() => createProvider(config), /DISABLED/);
});

test('disclosure requires current viewer evidence, same mapping, matching digits and half-open times', async t => {
  const { life, b, time } = setup(t);
  time(999);
  assert.equal(life.mayReveal(b), false);
  await life.advance(b);
  assert.equal(life.mayReveal(b), false);
  time(1000);
  assert.equal(life.mayReveal(b), true);
  for (const patch of [{ is_organizer: false }, { status: 'CANCELLED' }, { payment_status: 'PENDING' },
    { passcode_status: 'REVOKED' }, { deleted_at: 1 }, { cancelled_at: 1 }, { passcode_valid_until: null },
    { tuya_device_id: 'mock:other' }, { pod_id: 'mock:other' }, { id: 'mock:other' },
    { access_passcode: '1' + b.access_passcode.slice(1) }, { start_time: 2000 }]) {
    assert.equal(life.mayReveal({ ...b, ...patch }), false);
  }
  time(5000);
  assert.equal(life.mayReveal(b), false);
  assert.equal((await life.advance(b)).state, 'EXPIRED');
});

test('paid shared participant needs individual successful payment evidence', async t => {
  const { life, b } = setup(t);
  Object.assign(b, { booking_type: 'SHARED', participant_status: 'PAID', is_organizer: false });
  await assert.rejects(life.advance(b), /INELIGIBLE/);
  b.viewer_payment_status = 'SUCCESS';
  await life.advance(b);
  assert.equal(life.mayReveal(b), true);
  b.participant_status = 'REMOVED';
  assert.equal(life.mayReveal(b), false);
});

test('numeric policy configurable, leading zeros preserved, invalid values rejected', async t => {
  const { life, b, p, req } = setup(t);
  for (const value of [undefined, 123, 'abc', '', '１２３４５６７', b.access_passcode.slice(1)]) {
    await assert.rejects(life.advance({ ...b, access_passcode: value }), /UNSUPPORTED/);
    assert.equal(p.createTemporaryPasscode({ ...req, code: value }).state, 'REJECTED');
  }
  assert.equal((await life.advance(b)).state, 'PROVISIONED');
});

test('idempotent operation key, conflicts and stale generation rejected', async t => {
  const { p, req, life, b } = setup(t);
  const original = p.createTemporaryPasscode(req);
  assert.deepEqual(p.createTemporaryPasscode(req), original);
  for (const patch of [{ generation: 2 }, { operationKey: randomUUID() }, { device: 'mock:other' },
    { booking: 'mock:second', operationKey: randomUUID() }]) {
    assert.equal(p.createTemporaryPasscode({ ...req, ...patch }).state, 'CONFLICT');
  }
  await assert.rejects(life.advance(b, { ...life.snapshot(), generation: 2 }), /STALE/);
});

test('offline and pre-submission failure retry with original identity', async t => {
  const { p, b, life } = setup(t);
  const initial = life.snapshot();
  p.setOnline(false);
  assert.deepEqual(await life.advance(b), initial);
  p.setOnline(true);
  p.failNext('before');
  assert.deepEqual(await life.advance(b), initial);
  assert.equal((await life.advance(b)).operationKey, initial.operationKey);
  assert.equal(life.mayReveal(b), true);
});

test('possible submission only reconciles, never retries a create', async t => {
  const { p, b, make } = setup(t);
  const create = t.mock.fn(p.createTemporaryPasscode);
  const life = make({ ...p, createTemporaryPasscode: create });
  p.failNext('after');
  assert.equal((await life.advance(b)).state, 'CREATE_UNKNOWN');
  assert.equal(life.mayReveal(b), false);
  p.setOnline(false);
  assert.equal((await life.advance(b)).state, 'CREATE_UNKNOWN');
  p.setOnline(true);
  assert.equal((await life.advance(b)).state, 'PROVISIONED');
  assert.equal(create.mock.callCount(), 1);
});

test('cancellation before submission never provisions', async t => {
  const { life, b } = setup(t);
  life.cancel();
  assert.equal((await life.advance(b)).state, 'NOT_INSTALLED');
});

test('unknown create reconciles after cancellation even when the booking no longer carries a code', async t => {
  const { p, b, life } = setup(t);
  p.failNext('after');
  await life.advance(b);
  const cancelled = { ...b, status: 'CANCELLED', access_passcode: null };
  assert.equal((await life.advance(cancelled)).state, 'REVOCATION_PENDING');
  assert.equal(life.mayReveal(b), false);
  assert.equal((await life.advance(cancelled)).state, 'REVOKED');
});

test('mapping change revokes the original device and cannot transfer a pass', async t => {
  const { b, life, p, req } = setup(t);
  await life.advance(b);
  const moved = { ...b, tuya_device_id: 'mock:replacement' };
  assert.equal((await life.advance(moved)).state, 'REVOKED');
  assert.equal(life.mayReveal(b), false);
  assert.equal(p.keypad({ ...req, eventId: 'mock:old' }).granted, false);
});

test('expiry beats delayed installation, including a missed start window', async t => {
  const { b, life, time } = setup(t, { delayMs: 5000 });
  assert.equal((await life.advance(b)).state, 'PROVISIONING');
  assert.equal(life.mayReveal(b), false);
  time(5000);
  assert.equal((await life.advance(b)).state, 'EXPIRED');
  assert.equal(life.mayReveal(b), false);
});

test('confirmed creation failure and unknown capabilities fail closed', async t => {
  const { b, p, make } = setup(t);
  const failed = make({ ...p, createTemporaryPasscode: r => ({ operationKey: r.operationKey, state: 'REJECTED' }) });
  assert.equal((await failed.advance(b)).state, 'CREATE_FAILED');
  assert.equal(failed.mayReveal(b), false);
  const unknown = make({ ...p, getCapabilities: () => null });
  await assert.rejects(unknown.advance(b), /UNSUPPORTED/);
  assert.equal(unknown.mayReveal(b), false);
});

test('cancellation during concurrent submit reconciles late success and revokes independently', async t => {
  const { p, b, make, time } = setup(t, { delayMs: 50, revokeMs: 50 });
  const create = t.mock.fn(p.createTemporaryPasscode);
  const life = make({ ...p, createTemporaryPasscode: create });
  const original = life.snapshot();
  const first = life.advance(b);
  const concurrent = life.advance(b);
  life.cancel();
  await Promise.all([first, concurrent]);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(life.snapshot().state, 'PROVISIONING');
  time(1050);
  const revoking = await life.advance(b);
  assert.equal(revoking.state, 'REVOCATION_PENDING');
  assert.notEqual(revoking.operationKey, original.operationKey);
  assert.equal(life.mayReveal(b), false);
  await assert.rejects(life.advance(b, original), /STALE/);
  assert.equal((await life.advance(b)).state, 'REVOKING');
  time(1100);
  assert.equal((await life.advance(b)).state, 'REVOKED');
});

test('revocation failure, lost response and recovery never restore local disclosure', async t => {
  const { life, b, p } = setup(t);
  await life.advance(b);
  life.cancel();
  assert.equal(life.mayReveal(b), false);
  p.failNext('reject');
  assert.equal((await life.advance(b)).state, 'REVOKE_FAILED');
  p.failNext('after');
  assert.equal((await life.advance(b)).state, 'REVOKE_UNKNOWN');
  assert.equal((await life.advance(b)).state, 'REVOKED');
  assert.equal(life.mayReveal(b), false);
});

test('keypad, duplicate events, automatic relock and expiry are mock-only', async t => {
  const { p, req, b, life, time } = setup(t);
  await life.advance(b);
  const input = { ...req, eventId: 'mock:one' };
  const event = p.keypad(input);
  assert.equal(event.granted, true);
  assert.equal(event.source, 'MOCK');
  assert.equal(p.isLocked(req.device), false);
  time(1100);
  assert.equal(p.keypad(input), event);
  assert.equal(p.isLocked(req.device), true);
  assert.equal(p.getAccessEvents(b.id).length, 1);
  assert.equal(p.keypad({ ...req, code: 'bad', eventId: 'mock:two' }).granted, false);
  time(5000);
  assert.equal(p.keypad({ ...req, eventId: 'mock:three' }).granted, false);
  assert.equal(JSON.stringify([life.snapshot(), p.getAccessEvents(b.id)]).includes(req.code), false);
});

test('stale replies and raw provider errors cannot authorize or leak credentials', async t => {
  const { make, b, p } = setup(t);
  for (const createTemporaryPasscode of [
    () => ({ operationKey: randomUUID(), state: 'PROVISIONED' }),
    () => { throw Error(b.access_passcode); },
  ]) {
    const life = make({ ...p, createTemporaryPasscode });
    const result = await life.advance(b);
    assert.equal(result.state, 'CREATE_UNKNOWN');
    assert.equal(life.mayReveal(b), false);
    assert.equal(JSON.stringify(result).includes(b.access_passcode), false);
  }
});
