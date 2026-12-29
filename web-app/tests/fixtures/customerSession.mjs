// Browser fixtures only. Exercise the real session gate before mounting customer routes.
// Unsigned fixture, never accepted by the backend. Avoid a forced refresh every second.
export const sessionMarker = 'fixture.' + Buffer.from(JSON.stringify({
  exp: Math.floor(Date.now() / 1000) + 3600,
})).toString('base64url') + '.mock';

export function profileResponse(req, res, id) {
  const authenticated = req.method === 'GET' && req.headers.authorization === 'Bearer ' + sessionMarker;
  res.writeHead(authenticated ? 200 : 401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(authenticated
    ? { success: true, data: { id, name: 'Fixture Customer', accountStatus: 'ACTIVE' } }
    : { success: false }));
}
