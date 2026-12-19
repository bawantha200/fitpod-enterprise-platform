const { performance } = require('node:perf_hooks');

const DEFAULTS = { revocationMs: 1000, identityMs: 1500, totalMs: 3000 };
const MAX_DEADLINE_MS = 10000;

function readLimits(config) {
  if (config === undefined) return DEFAULTS;
  if (config === null || typeof config !== 'object' || Array.isArray(config)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(config))
    || Reflect.ownKeys(config).some(key => !Object.hasOwn(DEFAULTS, key))) {
    throw new Error('Invalid staff authorization deadlines');
  }

  const limits = { ...DEFAULTS, ...config };
  for (const value of Object.values(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_DEADLINE_MS) {
      throw new Error('Invalid staff authorization deadline');
    }
  }
  return limits;
}

function responseFinished(res) {
  return res.destroyed === true || res.closed === true || res.writableEnded === true;
}

function createStaffAuthorizationDeadline(res, deadlines, monotonicNow = () => performance.now()) {
  const controller = new AbortController();
  const { signal } = controller;
  let previous = 0;
  function readClock() {
    const value = monotonicNow();
    if (!Number.isFinite(value) || value < previous || value > Number.MAX_SAFE_INTEGER) {
      throw new Error('Invalid staff authorization monotonic clock');
    }
    previous = value;
    return value;
  }

  const startedAt = readClock();
  const limits = readLimits(deadlines);
  let disconnected = false;
  function disconnect() {
    disconnected = true;
    controller.abort(new Error('Staff authorization connection closed'));
  }
  // IncomingMessage can close normally once the body is read. Watch the
  // response instead, only while authorization is pending.
  res.once?.('close', disconnect);

  function check(until = limits.totalMs) {
    if (responseFinished(res)) disconnect();
    signal.throwIfAborted();
    const elapsed = readClock() - startedAt;
    if (elapsed >= until) throw new Error('Staff authorization deadline exceeded');
    return elapsed;
  }

  async function run(stage, operation) {
    const elapsed = check();
    const until = Math.min(limits.totalMs, elapsed + limits[stage]);
    let timer;
    let onAbort;
    try {
      const interrupted = new Promise((resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => controller.abort(new Error('Staff authorization deadline exceeded')), Math.ceil(until - elapsed));
      });
      // The race observes both fulfillment and rejection even if the operation
      // ignores cancellation. Only the winner can resume authorization.
      const pending = Promise.resolve().then(() => {
        const remainingMs = until - check(until);
        return operation({ signal, remainingMs });
      });
      const result = await Promise.race([interrupted, pending]);
      check(until); // Reject an overdue result even if the timer has not fired.
      return result;
    } catch (error) {
      controller.abort(new Error('Staff authorization interrupted'));
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  return {
    check,
    run,
    get disconnected() { return disconnected; },
    dispose() { res.removeListener?.('close', disconnect); },
  };
}

module.exports = { createStaffAuthorizationDeadline, responseFinished };
