import axios from 'axios';

const namespaces = { admin: 'admin', cafe: 'cafe' };
const resourcePath = /^(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?)+$/;
const sessionEndpoints = {
  '/auth/login': 'POST', '/auth/refresh': 'POST', '/auth/session': 'GET',
  '/auth/activity': 'POST', '/auth/logout': 'POST',
};

export class PortalApiError extends Error {
  constructor(kind, { status, retryAt, websiteContent } = {}) {
    super('Staff portal request failed.');
    this.kind = kind;
    this.status = status;
    this.retryAt = retryAt;
    if (websiteContent) this.websiteContent = websiteContent;
  }
}

export function portalError(error) {
  return error instanceof PortalApiError ? error : new PortalApiError('unavailable');
}

function apiRoot(configuredUrl, origin) {
  const value = import.meta.env?.PROD ? '/api'
    : (configuredUrl ?? (import.meta.env?.VITE_API_URL || import.meta.env?.VITE_API_BASE_URL)) || '/api';
  if (typeof value !== 'string' || !/^(?:https?:\/\/|\/(?!\/))/i.test(value) || value.includes('\\')) {
    throw new PortalApiError('configuration');
  }
  let url;
  try {
    url = new URL(value, origin);
  } catch {
    throw new PortalApiError('configuration');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
    || (origin?.startsWith('https:') && url.protocol !== 'https:')) throw new PortalApiError('configuration');
  const base = url.href.replace(/\/+$/, '');
  return base.endsWith('/api') ? base : base + '/api';
}

function retryTime(headers, now) {
  const value = headers?.['retry-after'];
  if (!value) return undefined;
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isSafeInteger(time) && time > now ? time : undefined;
}

export function createPortalTransport(portal, {
  configuredUrl,
  origin = globalThis.location?.origin,
  adapter = 'fetch',
  persistentAdmin = false,
  browserSession = false,
} = {}) {
  if (!Object.hasOwn(namespaces, portal) || (persistentAdmin && portal !== 'admin')
    || (browserSession && (!persistentAdmin || portal !== 'admin'))) throw new PortalApiError('configuration');
  const client = axios.create({ adapter, timeout: 10_000, withCredentials: false,
    fetchOptions: { redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' } });

  return async function request({ path, method = 'GET', params, data, signal, responseType, session, headers: requestHeaders, timeout = 10_000 }, token) {
    if (typeof path !== 'string' || resourcePath.exec(path)?.[0] !== path) throw new PortalApiError('configuration');
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120_000) throw new PortalApiError('configuration');
    const root = apiRoot(configuredUrl, origin);
    if (persistentAdmin && (!origin || root !== origin + '/api')) throw new PortalApiError('configuration');
    if (session && (!persistentAdmin || !Object.hasOwn(sessionEndpoints, path) || sessionEndpoints[path] !== method)) {
      throw new PortalApiError('configuration');
    }
    const url = `${root}/${namespaces[portal]}${path}`;
    const allowedHeaderNames = new Set(['content-type', 'x-website-content-field', 'x-website-content-version']);
    const headers = Object.fromEntries(Object.entries(requestHeaders || {}).filter(([name]) => allowedHeaderNames.has(name.toLowerCase())));
    if (token) headers.Authorization = `Bearer ${token}`;
    if (session) {
      headers['X-FitPod-Staff-Request'] = browserSession ? 'browser-v1' : '1';
      if (session.selector) headers[browserSession ? 'X-FitPod-Session-Ref' : 'X-FitPod-Tab'] = session.selector;
    }
    const withCredentials = Boolean(session && path !== '/auth/activity' && (path !== '/auth/logout' || !token));
    // The browser-profile lock must outlive any cookie-changing fetch. UI
    // cancellation gates its result without aborting the underlying request.
    const cookieMutation = browserSession && withCredentials && method === 'POST';
    try {
      const response = await client.request({ method, url, params, data, signal: cookieMutation ? undefined : signal, timeout,
        ...(cookieMutation && { timeout: 0 }), responseType, headers, withCredentials });
      return { data: response.data, status: response.status, headers: response.headers };
    } catch (error) {
      if (signal?.aborted || axios.isCancel(error)) throw new PortalApiError('cancelled');
      const status = error.response?.status;
      if (!status) throw new PortalApiError('network');
      const conflict = persistentAdmin && session && path === '/auth/refresh' && status === 409
        && error.response.data?.data?.code === 'STAFF_REFRESH_CONFLICT';
      const mismatch = browserSession && session && status === 409 && error.response.data?.data?.code === 'STAFF_SESSION_MISMATCH';
      const kind = conflict ? 'refresh-conflict' : mismatch ? 'session-mismatch' : { 400: 'input', 401: 'unauthorized', 403: 'forbidden', 413: 'input', 415: 'input',
        429: 'limited', 503: 'unavailable' }[status] ?? 'failed';
      let websiteContent;
      if (portal === 'admin' && /^\/website-contents(?:\/|$)/.test(path)) {
        const { code, errors } = error.response.data ?? {};
        websiteContent = {
          code: typeof code === 'string' && /^[A-Z_]{1,64}$/.test(code) ? code : undefined,
          errors: Array.isArray(errors) ? errors.slice(0, 100).flatMap((entry) => {
            const { field, message } = entry ?? {};
            if (typeof field !== 'string' || field.length > 160 || !/^sections(?:\.[a-zA-Z0-9]+)+$/.test(field)
              || typeof message !== 'string' || message.length > 250 || /[<>\p{Cc}]/u.test(message)) return [];
            return [{ field, message }];
          }) : [],
        };
      }
      throw new PortalApiError(kind, { status, websiteContent, retryAt: status === 429 ? retryTime(error.response.headers, Date.now()) : undefined });
    }
  };
}
