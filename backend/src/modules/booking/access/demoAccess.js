const { randomUUID, timingSafeEqual } = require('node:crypto');

const { instant, eligibility, accessWindow } = require('./accessPolicy');
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Single-process university demo. No hardware adapter or persistent writes.
function createAccess(repository, interval = Number(process.env.FITPOD_DEMO_UNLOCK_MS)) {
  const duration = Number.isInteger(interval) && interval >= 2000 && interval <= 60000 ? interval : 8000;
  const locks = new Map();
  const events = [];
  function handle(action) {
    return async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      const id = req.params.bookingId;
      const deny = () => res.status(403).json({ reason: 'ACCESS_DENIED' });
      if (!req.user?.id || !uuid.test(id)) return deny();
      try {
        const customer = await repository.getCustomerProfileId(req.user.id);
        if (!customer) return deny();
        if (action === 'history') {
          return res.json({ data: events.filter(e => e.customer === customer && e.item.bookingId === id)
            .map(e => e.item) });
        }
        const b = await repository.findBookingById(id, customer, action === 'status' ? 'status' : true);
        if (!b || b.id !== id || b.access_blocked || (b.durable && action === 'request')) return deny();
        const now = instant(b.server_now);
        const { start, end } = accessWindow(b);
        const eligible = eligibility(b, now, start, end);
        let state = eligible;
        if (b.durable && eligible === 'ACTIVE') state = b.lifecycle || 'ACCESS_DENIED';
        if (b.durable && eligible === 'ACCESS_DENIED' && b.passcode_status === 'REVOKED') state = 'REVOKED';
        if (state === 'ACTIVE' && action !== 'status' &&
            (typeof b.access_passcode !== 'string' || !/^\d{6}$/.test(b.access_passcode))) state = 'ACCESS_DENIED';
        const pod = b.pod_id;
        let until = locks.get(pod) || 0;
        if (until <= now) {
          locks.delete(pod);
          until = 0;
        }
        const info = { demo: true, bookingId: id, podName: b.pod_name, podNumber: b.pod_number };
        if (action === 'read' || action === 'status') {
          return res.json({ data: { ...info, podId: pod, now, start, end, state,
            provider: b.durable ? 'MOCK' : 'DEMO', credentialAvailable: state === 'ACTIVE',
            retryAfterMs: ['TEMPORARY_FAILURE','PREPARING','ACTIVE'].includes(state) ? 4000 : null,
            bookingStart: instant(b.start_time), bookingEnd: instant(b.end_time),
            until: state === 'ACTIVE' ? Math.min(until, end) : 0,
            ...(state === 'ACTIVE' && action === 'read' ? { passcode: b.access_passcode } : {}) } });
        }

        const { podId, passcode } = req.body || {};
        let reason = state;
        if (state === 'ACTIVE') {
          if (pod !== podId) reason = 'WRONG_POD';
          else if (typeof passcode !== 'string' || !/^\d{6}$/.test(passcode) ||
            !timingSafeEqual(Buffer.from(passcode), Buffer.from(b.access_passcode))) reason = 'INVALID_PASS';
          else if (until > now) reason = 'ALREADY_UNLOCKED';
          else {
            reason = 'ACCESS_GRANTED';
            until = Math.min(end, now + duration);
            locks.set(pod, until);
          }
        }
        const result = reason === 'ACCESS_GRANTED' ? reason : 'ACCESS_DENIED';
        const item = { ...info, id: randomUUID(), at: now, result, reason };
        events.unshift({ customer, item });
        if (events.length > 1000) events.pop();
        return res.json({ data: { result, reason, now, until: state === 'ACTIVE' ? until : 0 } });
      } catch {
        return res.status(503).json({ reason: 'ACCESS_FAILED' });
      }
    };
  }
  return { status: handle('status'), read: handle('read'), request: handle('request'), history: handle('history') };
}

module.exports = { createAccess };
