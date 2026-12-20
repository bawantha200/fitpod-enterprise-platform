export async function staffRequest(path, { method = 'GET', body, signal } = {}) {
  const headers = { 'X-FitPod-Operational-Staff': 'v1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch('/api/staff' + path, {
      method, headers, credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('The Staff Portal is temporarily unavailable.', { cause: error });
  }
  if (response.status === 204) return null;
  const payload = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok || !payload?.data) {
    throw Object.assign(new Error(payload?.message || 'The Staff Portal is temporarily unavailable.'), { status: response.status });
  }
  return payload.data;
}
