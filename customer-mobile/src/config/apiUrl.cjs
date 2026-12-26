function normalizeApiUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('EXPO_PUBLIC_API_URL must be an approved HTTPS API URL.');
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be an approved HTTPS API URL.');
  }

  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password
    || url.search || url.hash) {
    throw new Error('EXPO_PUBLIC_API_URL must use HTTPS and contain no credentials, query, or fragment.');
  }

  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = /\/api$/i.test(pathname) ? pathname : `${pathname}/api`;
  return url.href.replace(/\/+$/, '');
}

function resolveApiBaseUrl({ configuredUrl, platform } = {}) {
  if (configuredUrl) return normalizeApiUrl(configuredUrl);
  if (platform === 'web') return 'https://localhost:5001/api';
  throw new Error('Set EXPO_PUBLIC_API_URL to an approved HTTPS API URL before starting native mobile.');
}

module.exports = { normalizeApiUrl, resolveApiBaseUrl };
