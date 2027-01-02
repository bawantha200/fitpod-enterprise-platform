'use strict';

// Qualification harness only. No network client, credentials, startup registration or unlock command.
const { randomUUID } = require('node:crypto');
const { requireProvider, synthetic, supports } = require('./smartLockProvider');

const profiles = {
  wifi: { digits: 7, deleted: 0 },
  zigbee: { digits: 6, deleted: 4 },
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const positive = n => Number.isSafeInteger(n) && n > 0;
const disabled = () => { throw Error('TUYA_DISABLED'); };

function createTuyaContractProvider({ isolated, transport, qualification, clock = Date.now, timeoutMs = 3000 } = {}) {
  const q = Object.freeze({ ...qualification });
  if (process.env.NODE_ENV !== 'test' || isolated !== true || transport?.kind !== 'fixture' ||
      typeof transport.request !== 'function' || typeof transport.seal !== 'function' ||
      !synthetic(q.device) || !/^fixture[a-z0-9]+$/.test(q.deviceId) ||
      !positive(timeoutMs) || timeoutMs > 10000) disabled();
  const profile = Object.hasOwn(profiles, q.protocol) && profiles[q.protocol];
  const base = '/v1.0/devices/' + q.deviceId + '/door-lock';
  const records = new Map(); // One process only. Never use as a durable dispatch ledger.
  const operations = new Set();
  let caps;
  function guard() {
    if (process.env.NODE_ENV !== 'test' || transport.kind !== 'fixture') disabled();
  }
  async function call(method, path, body) {
    guard();
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(Error()); }, timeoutMs);
      });
      const reply = await Promise.race([transport.request({ method, path, body, signal: controller.signal }), timeout]);
      if (reply?.success !== true) throw Error();
      return reply.result;
    } catch { throw Error('TUYA_TRANSPORT_UNVERIFIED'); }
    finally { clearTimeout(timer); }
  }
  async function inspectDevice() {
    const info = await call('GET', '/v1.1/iot-03/devices/' + q.deviceId);
    if (!profile || !q.category || !q.productId || info?.id !== q.deviceId ||
        info.category !== q.category || info.product_id !== q.productId || q.digits !== profile.digits ||
        !positive(q.capacity) || ![q.custom, q.scheduled, q.confirmation, q.revocable].every(v => v === true)) {
      throw Error('UNQUALIFIED_LOCK');
    }
    return Object.freeze({ source: 'TUYA_CONTRACT', numeric: true, scheduled: true,
      revocable: true, confirmation: true, digits: profile.digits, online: info.online === true });
  }
  async function discover() {
    caps = undefined;
    caps = await inspectDevice();
    return caps;
  }
  function getCapabilities(device) {
    guard();
    if (!caps || device !== q.device) throw Error('UNQUALIFIED_LOCK');
    return caps;
  }
  function identify(req) {
    getCapabilities(req.device);
    if (!synthetic(req.booking) || !positive(req.generation) || !uuid.test(req.operationKey) ||
        !positive(req.start) || !positive(req.end) || req.start >= req.end) throw Error('INVALID_SCOPE');
    const key = req.booking + ':' + req.generation;
    const row = records.get(key);
    if (row && (row.start !== req.start || row.end !== req.end)) throw Error('SCOPE_CHANGED');
    return { key, row };
  }
  async function create(req, key, prior) {
    if (prior || operations.has(req.operationKey)) return 'UNKNOWN';
    const effective = Math.ceil(req.start / 1000);
    const invalid = Math.floor(req.end / 1000);
    if (!supports(caps, req.code) || (req.code.startsWith('0') && q.leadingZero !== true) ||
        req.start % 1000 || req.end % 1000 ||
        effective < 1e9 || invalid >= 1e10 || effective >= invalid) return 'REJECTED';
    if (clock() >= invalid * 1000) return 'EXPIRED';
    const row = { start: req.start, end: req.end, effective, invalid, create: req.operationKey, name: randomUUID() };
    records.set(key, row);
    operations.add(row.create);
    try {
      if (!(await inspectDevice()).online) return 'NOT_SENT';
      const ticket = await call('POST', base + '/password-ticket');
      if (!ticket?.ticket_id || !ticket.ticket_key || !positive(ticket.expire_time)) return 'NOT_SENT';
      // Encryption is an injected fixture boundary, never a plaintext fallback.
      const password = transport.seal(req.code, ticket.ticket_key);
      if (typeof password !== 'string' || !/^(?:[a-f0-9]{32})+$/i.test(password)) return 'NOT_SENT';
      if (clock() >= invalid * 1000) return 'EXPIRED';
      row.submitted = true;
      const result = await call('POST', base + '/temp-password', {
        name: row.name, password, password_type: 'ticket', ticket_id: ticket.ticket_id,
        effective_time: effective, invalid_time: invalid, type: 0,
      });
      if (!positive(result?.id)) return 'UNKNOWN';
      row.id = result.id;
      return 'PROVISIONING';
    } catch {
      return row.submitted ? 'UNKNOWN' : 'NOT_SENT';
    } finally {
      if (!row.submitted) { records.delete(key); operations.delete(row.create); }
    }
  }
  async function status(row, removing) {
    if (!row?.id) return 'UNKNOWN';
    const info = await call('GET', base + '/temp-password/' + row.id);
    if (info?.id !== row.id || info.name !== row.name ||
        info.effective_time !== row.effective || info.invalid_time !== row.invalid) return 'UNKNOWN';
    if (info.phase === profile.deleted) return 'REVOKED';
    if (removing) return info.phase === 3 && q.protocol === 'wifi' ? 'REVOKING' : 'UNKNOWN';
    if (row.revoke) return 'UNKNOWN';
    if (info.phase === 2 && info.delivery_status === 2) return 'PROVISIONED';
    if (info.phase === 1 && info.delivery_status === 1) return 'PROVISIONING';
    return 'UNKNOWN';
  }
  async function execute(req, action) {
    guard();
    const {key, row} = identify(req);
    const operationKey = req.operationKey;
    const result = state => ({ operationKey, state });
    try {
      if (action === 'create') return result(await create(req, key, row));
      if (!row?.id) return result('UNKNOWN');
      if (action === 'check') {
        if (operationKey !== row.create || row.revoke) return result('UNKNOWN');
        const state = await status(row, false);
        return result(row.revoke ? 'UNKNOWN' : state);
      }
      if (action === 'revoke') {
        if (row.revoke || operations.has(operationKey)) return result('UNKNOWN');
        row.revoke = operationKey;
        operations.add(operationKey);
        const ok = await call('DELETE', base + '/temp-passwords/' + row.id);
        return result(ok === true ? 'REVOKING' : 'UNKNOWN');
      }
      return result(row.revoke === operationKey ? await status(row, true) : 'UNKNOWN');
    } catch { return result('UNKNOWN'); }
  }
  async function getAccessEvents(req, page = 1) {
    const {row} = identify(req);
    if (!row?.id || req.operationKey !== row.create || !positive(page) || q.events !== true ||
        await status(row, false) !== 'PROVISIONED') throw Error('EVENTS_UNAVAILABLE');
    const query = '?page_no=' + page + '&page_size=20&start_time=' + row.effective + '&end_time=' + row.invalid;
    const data = await call('GET', base + '/open-logs' + query);
    if (!Array.isArray(data?.logs)) throw Error('EVENTS_UNAVAILABLE');
    return data.logs.flatMap(log => {
      const statuses = Array.isArray(log?.status) ? log.status : [log?.status];
      if (!statuses.some(s => s?.code === 'unlock_temporary' && String(s.value) === String(row.id))) return [];
      if (!positive(log.update_time)) return [];
      const at = log.update_time < 1e10 ? log.update_time * 1000 : log.update_time;
      if (at < row.start || at >= row.end) return [];
      return [{ source: 'TUYA_CONTRACT', booking: req.booking, at, method: 'TEMPORARY' }];
    });
  }
  return requireProvider(Object.freeze({
    discover, getCapabilities, getAccessEvents,
    createTemporaryPasscode: req => execute(req, 'create'),
    getProvisioningStatus: req => execute(req, 'check'),
    revokeTemporaryPasscode: req => execute(req, 'revoke'),
    getRevocationStatus: req => execute(req, 'removed'),
  }));
}

module.exports = { createTuyaContractProvider };
