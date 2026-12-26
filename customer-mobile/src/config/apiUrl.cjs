function isPrivateIPv4(hostname) {
  const octets = hostname.split('.');
  if (octets.length !== 4 || !octets.every(octet => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)) {
    return false;
  }
  const [first, second] = octets.map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

function allowDevHttp(raw, { platform, dev, allowInsecureDevLan }) {
  if (dev !== true || allowInsecureDevLan !== 'true' || (platform !== 'android' && platform !== 'ios')) {
    return false;
  }
  // Inspect the literal authority before URL can expand numeric, hex or abbreviated IPv4.
  const match = /^http:\/\/(localhost|[\d.]+):(\d{1,5})(?:\/|$)/i.exec(raw);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) return false;
  const host = match[1].toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || isPrivateIPv4(host);
}

function normalizeApiUrl(value, options = {}) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('EXPO_PUBLIC_API_URL must be an approved HTTPS API URL.');
  }

  const raw = value.trim();
  if ((!/^https:\/\//i.test(raw) && !allowDevHttp(raw, options)) ||
      /[\\?#\r\n\t]/.test(raw) || /^https?:\/\/[^/]*@/i.test(raw)) {
    throw new Error('EXPO_PUBLIC_API_URL must use HTTPS unless explicitly allowed for native development.');
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be an approved HTTPS API URL.');
  }

  if (!url.hostname || url.username || url.password
    || url.search || url.hash) {
    throw new Error('EXPO_PUBLIC_API_URL must use HTTPS and contain no credentials, query, or fragment.');
  }

  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = /\/api$/i.test(pathname) ? pathname : `${pathname}/api`;
  // URL strips the default HTTP port. Keep it explicit for the native auth recheck.
  if (url.protocol === 'http:' && !url.port) return 'http://' + url.hostname + ':80' + url.pathname;
  return url.href.replace(/\/+$/, '');
}

function resolveApiBaseUrl({ configuredUrl, platform, dev, allowInsecureDevLan } = {}) {
  if (configuredUrl) return normalizeApiUrl(configuredUrl, { platform, dev, allowInsecureDevLan });
  if (platform === 'web') return 'https://localhost:5001/api';
  throw new Error('Set EXPO_PUBLIC_API_URL to an approved HTTPS API URL before starting native mobile.');
}

module.exports = { normalizeApiUrl, resolveApiBaseUrl };
