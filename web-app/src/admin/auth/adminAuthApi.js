import { createPortalTransport, PortalApiError } from '../../shared/services/api/portalTransport.js';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const tabSelector = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const isTabSelector = value => typeof value === 'string' && value.length === 36 && tabSelector.test(value);
export const adminPersistentMode = import.meta.env?.VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED === 'true';
export const adminPersistentProtocol = import.meta.env?.VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL ?? 'tab-v1';

function unwrap(response) {
  if (response.data?.success !== true) throw new PortalApiError('response');
  return response.data.data;
}

function isAdmin(user) {
  return typeof user?.id === 'string' && user.id.length === 36 && uuid.test(user.id)
    && user.userType === 'STAFF' && ['ADMIN', 'SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(user.role);
}

function tokenResult(result) {
  if (!isAdmin(result?.user) || result.tokenType !== 'Bearer' || typeof result.accessToken !== 'string'
    || result.accessToken.length > 4096 || jwt.exec(result.accessToken)?.[0] !== result.accessToken
    || !Number.isInteger(result.expiresIn) || result.expiresIn < 1 || result.expiresIn > 900) {
    throw new PortalApiError('response');
  }
  return { token: result.accessToken, expiresIn: result.expiresIn, userId: result.user.id.toLowerCase() };
}

function browserTiming(data, expectedRef) {
  const { sessionRef, serverNow, lastActivityAt, idleExpiresAt } = data ?? {};
  const times = [serverNow, lastActivityAt, idleExpiresAt].map(value => typeof value === 'string' ? Date.parse(value) : NaN);
  const [server, activity, idle] = times;
  if (!isTabSelector(sessionRef) || (expectedRef && expectedRef !== sessionRef) || !times.every(Number.isFinite)
    || activity > server || server >= idle || idle - activity !== 900_000) throw new PortalApiError('response');
  return { sessionRef, serverNow: server, lastActivityAt: activity, idleExpiresAt: idle };
}

function persistentResult(result, browserSession, expectedRef) {
  const base = tokenResult(result);
  let claims;
  try {
    claims = JSON.parse(atob(base.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
  } catch {
    throw new PortalApiError('response');
  }
  const idleAt = Date.parse(result.idleExpiresAt);
  const selector = browserSession ? result.sessionRef : result.tabSelector;
  if (!isTabSelector(selector) || !Number.isFinite(idleAt)
    || !Number.isSafeInteger(claims?.iat) || !Number.isSafeInteger(claims.exp)
    || claims.exp - claims.iat !== base.expiresIn || claims.exp * 1000 > idleAt
    || typeof claims.sid !== 'string' || !uuid.test(claims.sid) || claims.sub !== base.userId
    || claims.role !== result.user.role || claims.userId !== base.userId || claims.aud !== (browserSession ? 'fitpod-admin-browser' : 'fitpod-admin')
    || (browserSession && claims.sid !== selector)) throw new PortalApiError('response');
  // These claims are used to schedule requests. /me verifies the token on the server.
  const issuedAt = claims.iat * 1000;
  if (browserSession) {
    const timing = browserTiming(result, expectedRef);
    // JWT issuance can use the app clock while session timing comes from the
    // database. The database-time access deadline still must be in the future.
    if (issuedAt > timing.serverNow || claims.exp * 1000 <= timing.serverNow) {
      throw new PortalApiError('response');
    }
    return { ...base, ...timing, accessExpiresAt: claims.exp * 1000 };
  }
  if (idleAt - issuedAt > 901_000) throw new PortalApiError('response');
  return { ...base, selector: result.tabSelector, idleMs: idleAt - issuedAt, accessMs: base.expiresIn * 1000 };
}

export function createAdminAuthApi(transport, { persistent = false, protocol = 'tab-v1', cafeTransport } = {}) {
  const browserSession = persistent && protocol === 'browser-v1';
  if (persistent && !browserSession && protocol !== 'tab-v1') throw new PortalApiError('configuration');
  transport ??= createPortalTransport('admin', {
    configuredUrl: import.meta.env?.VITE_ADMIN_AUTH_API_URL,
    persistentAdmin: persistent,
    browserSession,
  });
  cafeTransport ??= createPortalTransport('cafe', {
    configuredUrl: import.meta.env?.VITE_ADMIN_AUTH_API_URL,
  });
  async function operation(path, { method = 'POST', selector, signal, data, token } = {}) {
    return transport({ path: '/auth/' + path, method, signal, data, session: { selector } }, token);
  }

  return {
    async login({ email, password }, signal, selector) {
      const data = { email: email.trim().toLowerCase(), password };
      const result = unwrap(await (persistent ? operation('login', { signal, selector, data })
        : transport({ path: '/auth/login', method: 'POST', signal, data })));
      if (persistent) return persistentResult(result, browserSession);
      if (Object.hasOwn(result ?? {}, 'tabSelector') || Object.hasOwn(result ?? {}, 'idleExpiresAt')) throw new PortalApiError('response');
      return tokenResult(result);
    },
    async identity(token, signal) {
      const user = unwrap(await transport({ path: '/auth/me', signal }, token));
      if (!isAdmin(user) || typeof user.name !== 'string' || !user.name.trim() || typeof user.email !== 'string'
        || !user.email.trim() || (user.employeeCode !== null && typeof user.employeeCode !== 'string')) {
        throw new PortalApiError('response');
      }
      if (user.permissions !== undefined && (!Array.isArray(user.permissions)
        || user.permissions.some(code => typeof code !== 'string' || !/^admin\.[a-z_]+(?:\.[a-z_]+)+$/.test(code)))) {
        throw new PortalApiError('response');
      }
      return { id: user.id.toLowerCase(), name: user.name, email: user.email, role: user.role,
        userType: user.userType, employeeCode: user.employeeCode,
        ...(user.permissions === undefined ? {} : { permissions: [...new Set(user.permissions)].sort() }) };
    },
    async logout(token, signal, selector) {
      if (persistent) {
        if ((await operation('logout', { token, signal, selector })).status !== 204) throw new PortalApiError('response');
        return;
      }
      const data = unwrap(await transport({ path: '/auth/logout', method: 'POST', signal }, token));
      if (data !== null) throw new PortalApiError('response');
    },
    async refresh(selector, signal) {
      const result = persistentResult(unwrap(await operation('refresh', { selector, signal })), browserSession, selector);
      if (!browserSession && result.selector !== selector) throw new PortalApiError('response');
      return result;
    },
    async status(selector, signal) {
      const response = await operation('session', { method: 'GET', selector, signal });
      if (browserSession && response.status === 200) return browserTiming(unwrap(response), selector);
      if (browserSession || response.status !== 204) throw new PortalApiError('response');
    },
    async activity(kind, token, selector, signal) {
      const data = unwrap(await operation('activity', { token, selector, signal, data: { kind } }));
      if (browserSession) {
        if (typeof data?.extended !== 'boolean' || (kind === 'continue' && !data.extended)) throw new PortalApiError('response');
        return { ...browserTiming(data, selector), extended: data.extended };
      }
      const duration = Date.parse(data?.idleExpiresAt) - Date.parse(data?.serverTime);
      if (duration !== 900_000) throw new PortalApiError('response');
      return duration;
    },
    request(options, token) {
      if (persistent && (options.session || /^\/auth(?:\/|$)/i.test(options.path))) throw new PortalApiError('configuration');
      const namespace = options.namespace ?? 'admin';
      if (!['admin', 'cafe'].includes(namespace)) throw new PortalApiError('configuration');
      const requestOptions = { ...options };
      delete requestOptions.namespace;
      return (namespace === 'cafe' ? cafeTransport : transport)(requestOptions, token);
    },
  };
}
