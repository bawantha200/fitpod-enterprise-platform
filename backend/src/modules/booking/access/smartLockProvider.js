'use strict';

const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

// Contract: commands carry a stable operationKey, booking, generation, device
// and validity window. Status reads use the same identity, never the code.
const methods = ['getCapabilities', 'createTemporaryPasscode', 'getProvisioningStatus',
  'revokeTemporaryPasscode', 'getRevocationStatus', 'getAccessEvents'];

function requireProvider(provider) {
  if (!methods.every(name => typeof provider?.[name] === 'function')) throw Error('INVALID_PROVIDER');
  return provider;
}

function supports(c, code) {
  return c?.numeric === true && c.scheduled === true && c.revocable === true &&
    c.confirmation === true && Number.isSafeInteger(c.digits) && c.digits > 0 &&
    typeof code === 'string' && code.length === c.digits && /^[0-9]+$/.test(code);
}

// Synthetic namespace only. Never derive opt-in from a request or default to mock.
const synthetic = id => typeof id === 'string' && /^mock:[a-z0-9_-]{1,64}$/i.test(id);
function createProvider({ provider, isolated, capabilities, clock, delayMs = 0, revokeMs = 0,
  relockMs = 8000, storage } = {}) {
  if (!['test', 'development'].includes(process.env.NODE_ENV) ||
      process.env.FITPOD_ACCESS_MOCK_ENABLED !== 'true' || provider !== 'mock' || isolated !== true) {
    throw Error('ACCESS_PROVIDER_DISABLED');
  }
  if (!supportsConfiguration(capabilities) || typeof clock !== 'function' ||
      ![delayMs, revokeMs, relockMs].every(n => Number.isSafeInteger(n) && n >= 0) || !relockMs) {
    throw Error('INVALID_MOCK_CONFIGURATION');
  }
  if (storage && process.env.NODE_ENV !== 'test') throw Error('ISOLATED_STORAGE_REQUIRED');
  return new MockSmartLockProvider({ capabilities, clock, delayMs, revokeMs, relockMs, storage });
}

function supportsConfiguration(c) {
  return Number.isSafeInteger(c?.digits) && c.digits >= 1 && c.digits <= 64 &&
    supports(c, '0'.repeat(c.digits)); // synthetic test bounds only
}

// In memory unless the test harness supplies storage. No physical controls or stored plaintext codes.
function MockSmartLockProvider({ capabilities, clock, delayMs, revokeMs, relockMs, storage }) {
  const caps = Object.freeze({ numeric: true, scheduled: true, revocable: true,
    confirmation: true, digits: capabilities.digits, source: 'MOCK' });
  const snapshot = storage?.load() ?? { key: randomBytes(32), operations: new Map(),
    records: new Map(), events: new Map(), locks: new Map() };
  const { key, operations, records, events, locks } = snapshot;
  let broken = false;
  function persist() {
    try { storage?.save(snapshot); }
    catch { broken = true; throw Error('MOCK_STORAGE_FAILURE'); }
  }
  const digest = code => createHmac('sha256', key).update(code).digest();
  let online = true;
  let fault;
  const result = state => ({ source: 'MOCK', state });
  function state(row) {
    const now = clock();
    if (!Number.isSafeInteger(now)) return 'UNKNOWN';
    if (now >= row.end) return 'EXPIRED';
    if (row.removeAt != null) return now >= row.removeAt ? 'REVOKED' : 'REVOKING';
    return now >= row.ready ? 'PROVISIONED' : 'PROVISIONING';
  }
  function execute(req, action, read) {
    const { booking, device, generation, operationKey, start, end, code } = req;
    const now = clock();
    if (!synthetic(booking) || !synthetic(device) || !operationKey ||
        ![start, end, generation, now].every(Number.isSafeInteger) || start >= end || generation < 1) {
      return result('INVALID_REQUEST');
    }
    if (!online) return result(read ? 'UNKNOWN' : 'NOT_SENT');
    const identity = JSON.stringify([booking, device, generation, start, end, action]);
    const previous = operations.get(operationKey);
    if (previous) {
      if (previous.identity !== identity || (!read && action === 'create' &&
          (!supports(caps, code) || !timingSafeEqual(previous.row.hash, digest(code))))) return result('CONFLICT');
      return result(state(previous.row));
    }
    if (read) return result('UNKNOWN');
    const failure = fault;
    fault = undefined;
    if (failure === 'before') return result('NOT_SENT');
    let row = records.get(booking);
    if (action === 'create') {
      if (!supports(caps, code) || now >= end) return result('REJECTED');
      if (row && (generation <= row.generation || !['REVOKED', 'EXPIRED'].includes(state(row)))) {
        return result('CONFLICT');
      }
      const hash = digest(code);
      for (const other of records.values()) {
        if (device === other.device && !['REVOKED', 'EXPIRED'].includes(state(other)) &&
            start < other.end && end > other.start && timingSafeEqual(hash, other.hash)) return result('CONFLICT');
      }
      row = { booking, device, generation, start, end, hash, ready: now + delayMs, provision: req.provision };
      records.set(booking, row);
    } else {
      if (!row || row.device !== device || row.generation !== generation ||
          start !== row.start || end !== row.end) return result('CONFLICT');
      if (failure === 'reject') return result('REJECTED');
      row.removeAt ??= now + revokeMs;
      locks.delete(device);
    }
    operations.set(operationKey, { identity, row });
    persist();
    return result(failure === 'after' ? 'UNKNOWN' : state(row));
  }

  return Object.freeze({
    getCapabilities: () => caps,
    createTemporaryPasscode: req => reply(req, 'create', false),
    getProvisioningStatus: req => reply(req, 'create', true),
    revokeTemporaryPasscode: req => reply(req, 'revoke', false),
    getRevocationStatus: req => reply(req, 'revoke', true),
    getAccessEvents: booking => [...events.values()].filter(e => e.booking === booking),
    // Test harness only. Simulates a keypad, never an application unlock command.
    setOnline(value) { online = value === true; },
    failNext(kind) { fault = kind; },
    isLocked(device) {
      const now = clock();
      return !Number.isSafeInteger(now) || !(locks.get(device) > now);
    },
    keypad({ booking, device, code, eventId }) {
      if (broken) throw Error('MOCK_STORAGE_FAILURE');
      if (!synthetic(eventId) || !synthetic(booking) || !synthetic(device)) throw Error('INVALID_EVENT');
      if (events.has(eventId)) {
        const prior = events.get(eventId);
        if (prior.booking !== booking || prior.device !== device) throw Error('EVENT_CONFLICT');
        return prior;
      }
      const row = records.get(booking);
      const at = clock();
      const granted = Boolean(online && row && row.device === device && state(row) === 'PROVISIONED' &&
        at >= row.start && at < row.end && supports(caps, code) && timingSafeEqual(row.hash, digest(code)));
      if (granted && !(locks.get(device) > at)) locks.set(device, Math.min(at + relockMs, row.end));
      const event = Object.freeze({ source: 'MOCK', eventId, booking, device, at, granted });
      events.set(eventId, event);
      persist();
      return event;
    },
  });

  function reply(req, action, read) {
    if (broken) throw Error('MOCK_STORAGE_FAILURE');
    if (typeof req?.operationKey !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(req.operationKey)) return result('INVALID_REQUEST');
    return { ...execute(req, action, read), operationKey: req.operationKey };
  }
}

module.exports = { createProvider, requireProvider, supports, synthetic };
