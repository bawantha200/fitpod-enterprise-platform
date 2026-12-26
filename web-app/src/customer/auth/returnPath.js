const unsafeReturnPath = /[\\\p{Cc}]/u;

/** Return an internal path without allowing external or protocol-relative redirects. */
export function safeCustomerReturnPath(value, fallback = '/customer/home') {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || unsafeReturnPath.test(value)) {
    return fallback;
  }
  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.origin !== window.location.origin || parsed.pathname.startsWith('//')) return fallback;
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
