'use strict';

const { randomUUID, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { eligibility, accessWindow } = require('./accessPolicy');
const { requireProvider, supports, synthetic } = require('./smartLockProvider');

// In-memory coordinator for one synthetic generation. The caller supplies fresh,
// viewer-scoped repository evidence. No route or settlement hook is registered.
function createLifecycle({ provider, booking, clock, generation = 1 }) {
  requireProvider(provider);
  const { id, pod_id: pod, tuya_device_id: device } = booking;
  const { start, end } = accessWindow(booking);
  if (![id, pod, device].every(synthetic) || !Number.isSafeInteger(generation) || generation < 1 ||
      typeof clock !== 'function' || ![start, end].every(Number.isSafeInteger) || start >= end) {
    throw Error('INVALID_ACCESS_CONTEXT');
  }
  const scope = { booking: id, generation, device, start, end };
  const key = randomBytes(32);
  const digest = code => createHmac('sha256', key).update(code).digest();
  let hash;
  let desired = 'AUTHORIZED';
  let state = 'REQUESTED';
  let action = 'create';
  let operationKey = randomUUID();
  let inFlight = false;
  function snapshot() {
    return { desired, state, operationKey, generation };
  }
  function cancel() {
    desired = 'REVOKED';
    if (action === 'create' && state === 'PROVISIONED') {
      action = 'revoke';
      operationKey = randomUUID();
      state = 'REVOCATION_PENDING';
    } else if (state === 'REQUESTED' || state === 'CREATE_FAILED') {
      state = 'NOT_INSTALLED';
    }
    return snapshot();
  }
  function authorized(b) {
    const window = accessWindow(b);
    return b.id === id && b.pod_id === pod && b.tuya_device_id === device &&
      window.start === start && window.end === end && eligibility(b, clock(), start, end);
  }
  function mayReveal(b) {
    try {
      return desired === 'AUTHORIZED' && state === 'PROVISIONED' && authorized(b) === 'ACTIVE' &&
        supports(provider.getCapabilities(device), b.access_passcode) &&
        timingSafeEqual(hash, digest(b.access_passcode));
    } catch { return false; }
  }

  // A status read never resubmits an uncertain write. A completed create after
  // cancellation must still be observed, then revoked under a different key.
  async function advance(b, expected = snapshot()) {
    if (expected.operationKey !== operationKey || expected.generation !== generation) {
      throw Error('STALE_OPERATION');
    }
    if (b.id !== id) throw Error('WRONG_BOOKING');
    if (b.pod_id !== pod || b.tuya_device_id !== device ||
        b.status === 'CANCELLED' || b.cancelled_at != null || b.deleted_at != null ||
        b.passcode_status === 'REVOKED' || b.passcode_status === 'EXPIRED' ||
        b.status === 'EXPIRED' || b.status === 'COMPLETED' || clock() >= end) cancel();
    if (inFlight || ['EXPIRED', 'REVOKED', 'NOT_INSTALLED', 'CREATE_FAILED'].includes(state)) return snapshot();
    const creating = action === 'create';
    const submit = state === 'REQUESTED' || state === 'REVOCATION_PENDING' || state === 'REVOKE_FAILED';
    const unknown = creating ? 'CREATE_UNKNOWN' : 'REVOKE_UNKNOWN';
    const req = { ...scope, operationKey };
    if (creating && submit) {
      if (desired !== 'AUTHORIZED' || !['NOT_YET', 'ACTIVE'].includes(authorized(b))) throw Error('INELIGIBLE');
      let caps;
      try { caps = provider.getCapabilities(device); } catch { throw Error('CAPABILITIES_UNAVAILABLE'); }
      if (!supports(caps, b.access_passcode)) throw Error('UNSUPPORTED_CREDENTIAL');
      req.code = b.access_passcode;
      if (hash && !timingSafeEqual(hash, digest(req.code))) throw Error('CREDENTIAL_CHANGED');
      hash = digest(req.code);
    }
    const method = creating
      ? (submit ? 'createTemporaryPasscode' : 'getProvisioningStatus')
      : (submit ? 'revokeTemporaryPasscode' : 'getRevocationStatus');
    inFlight = true;
    state = creating ? 'PROVISIONING' : 'REVOKING';
    try {
      let outcome;
      try {
        const reply = await provider[method](req);
        if (reply?.operationKey === operationKey) outcome = reply.state;
      } catch { outcome = 'UNKNOWN'; }
      const allowed = creating ? ['PROVISIONED', 'PROVISIONING', 'EXPIRED', 'REVOKED']
        : ['REVOKING', 'REVOKED', 'EXPIRED'];
      if (allowed.includes(outcome)) state = outcome;
      else if (submit && outcome === 'NOT_SENT') state = creating ? 'REQUESTED' : 'REVOCATION_PENDING';
      else if (submit && outcome === 'REJECTED') state = creating ? 'CREATE_FAILED' : 'REVOKE_FAILED';
      else state = unknown;
      if (desired === 'REVOKED' || clock() >= end) cancel();
      return snapshot();
    } finally {
      inFlight = false;
    }
  }
  return Object.freeze({ advance, cancel, mayReveal, snapshot });
}

module.exports = { createLifecycle };
