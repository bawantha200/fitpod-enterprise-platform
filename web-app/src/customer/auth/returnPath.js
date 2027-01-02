const unsafeReturnPath = /[\\\p{Cc}]/u;
const customerDestinations = [
  /^\/(?:customer\/home|customer\/booking\/new|wallet(?:\/history)?|profile|friends|contact)\/?$/i,
  /^\/customer\/invitations(?:\/[a-z0-9_-]+)?\/?$/i,
  /^\/customer\/bookings(?:\/[a-z0-9_-]+(?:\/(?:group|payment|receipt|success))?)?\/?$/i,
  /^\/cafe-order(?:\/(?:cart|pay|orders|(?:orders|success)\/[a-z0-9_-]+))?\/?$/i,
];

/** Return an internal path without allowing external or protocol-relative redirects. */
export function safeCustomerReturnPath(value, fallback = '/customer/home') {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || unsafeReturnPath.test(value)) {
    return fallback;
  }
  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.origin !== window.location.origin || !customerDestinations.some(pattern => pattern.test(parsed.pathname))) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function requestedCustomerReturnPath(search, fallback = '/customer/home') {
  return safeCustomerReturnPath(new URLSearchParams(search || '').get('next'), fallback);
}

export function customerLoginPath(next) {
  const safeNext = safeCustomerReturnPath(next);
  return `/login?next=${encodeURIComponent(safeNext)}`;
}
