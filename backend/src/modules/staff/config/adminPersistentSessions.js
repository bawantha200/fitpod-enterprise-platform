const { createStaffSessionRepository } = require('../repositories/staffSessionRepository');
const { createStaffPersistentSessionService } = require('../services/staffPersistentSessionService');
const { BROWSER_PROTOCOL, TAB_PROTOCOL } = require('./adminSessionProtocol');

function createAdminPersistentSessions(pool, staffAuthorization, env = process.env) {
  const enabled = env.ADMIN_PERSISTENT_SESSIONS_ENABLED;
  if (enabled === undefined || enabled === 'false') return undefined;
  const protocol = env.ADMIN_PERSISTENT_SESSION_PROTOCOL ?? TAB_PROTOCOL;
  if (![TAB_PROTOCOL, BROWSER_PROTOCOL].includes(protocol)) return {};

  const origin = env.ADMIN_SESSION_ORIGIN;
  let parsed;
  try { parsed = new URL(origin); } catch { return {}; }
  const localHttp = env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && parsed.hostname === 'localhost';
  if (enabled !== 'true' || parsed.origin !== origin || parsed.username || parsed.password
    || (parsed.protocol !== 'https:' && !localHttp) || !staffAuthorization?.signingKey) return {};

  return { origin, localHttp, protocol,
    service: createStaffPersistentSessionService(createStaffSessionRepository(pool), staffAuthorization.signingKey, protocol) };
}

function adminSessionCors(cutover, ordinaryOptions) {
  return (req, callback) => {
    const path = /^\/api\/admin\/auth\/(login|me|refresh|session|activity|logout)\/?$/i.exec(req.path);
    if (!cutover || !path) return callback(null, ordinaryOptions);
    req.res.vary('Origin');
    const operation = path[1].toLowerCase();
    const allowed = Boolean(cutover.origin && req.get('Origin') === cutover.origin);
    return callback(null, {
      origin: allowed ? cutover.origin : false,
      credentials: allowed && ['login', 'refresh', 'session', 'logout'].includes(operation),
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-FitPod-Staff-Request',
        cutover.protocol === BROWSER_PROTOCOL ? 'X-FitPod-Session-Ref' : 'X-FitPod-Tab'],
      exposedHeaders: ['Retry-After'],
    });
  };
}

module.exports = { createAdminPersistentSessions, adminSessionCors };
