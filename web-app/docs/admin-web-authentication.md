# Admin web authentication

## Routes and sessions

`/admin/login` is the public sign-in route for the Admin portal. All other `/admin` routes, including nested routes and the fallback page, sit behind `RequireAdminSession`. Unauthenticated navigation redirects to the login route with a validated internal return path in React Router state. After login, `GET /api/admin/auth/me` supplies the authoritative Staff/Admin identity. Protected pages mount only after the identity is verified and matches the issued account ID.

The Admin provider owns one in-memory session for the Admin route tree. A full reload or leaving the Admin tree clears the session and requires sign-in again. The provider uses the issued lifetime, with a maximum of 900 seconds, and starts the countdown when login starts. It checks expiration on protected requests, navigation, timer callbacks, focus, page restoration and visibility changes. Session replacement or clearance aborts outstanding Admin requests and ignores stale responses. Customer storage and sign-in remain on the existing Customer client. Café Staff can reuse the portal transport with its own scope in a future phase.

## API and errors

`adminAuthApi.js` maps `POST /api/admin/auth/login`, `GET /api/admin/auth/me`, and bodyless `POST /api/admin/auth/logout`. It validates the response envelope and identity shape. `portalTransport.js` resolves `VITE_API_URL`, then `VITE_API_BASE_URL`, then same-origin `/api`. It confines every request to the configured backend and selected portal namespace, omits cookies, blocks redirects, and exposes sanitized errors. Deploy the web app and backend over HTTPS. Verify allowed origins if the API runs on a different origin.

| Result | Portal behavior |
| --- | --- |
| Login `401` | Generic invalid-credentials message and a fresh password entry. |
| Authenticated request `401` | Invalidates only the matching Admin session and returns the portal to sign-in. |
| Authenticated request `403` | Clears the Admin session and restricted content, and displays access denied. |
| `429` | Displays rate limiting and disables login until a readable `Retry-After` expires. Expose `Retry-After` in deployment CORS for cross-origin browsers if needed. |
| `503` or network failure | Displays a retryable failure. The client never automatically retries credential submissions or non-idempotent requests. |

Logout immediately hides the restricted portal and cancels its business requests. A `200` or unusable-token `401` clears the Admin session. A failure leaves a locked screen with server logout retry and a separate local sign-out option. Local sign-out removes browser access, and server revocation remains unconfirmed until a successful logout or token expiry.

## Admin Booking handoff

Future Admin viewmodels can call `session.request` from `useAdminSession()` with `{ path, method, params, data, signal, responseType }`. Pass resource paths within the Admin namespace, such as `/bookings`, `/bookings/calendar`, or `/bookings/export.csv`. To download CSV, pass `responseType: 'blob'`. The result contains `{ data, status, headers }`. Use `status` and `kind` on sanitized errors for panel loading, retry, and error states. The boundary owns `401` and `403` presentation. The transport handles outbound credentials and cancellation. If CSV needs `Content-Disposition` across origins, configure CORS to expose it or use the documented deterministic filename.

Booking still uses its existing mock dataset. Before enabling the live Booking integration, provision an approved staff account, verify signing and revocation against the approved database, verify login and logout in the intended browser/TLS deployment, and obtain approval for the Booking mount. A future persistent session would need an approved server-managed refresh credential, rotation and reuse detection, secure cookie and CSRF design where applicable, and cross-portal isolation.

## Mocked browser check

Use the existing Node and Vite tooling and a locally installed Chromium browser. From `web-app/`, set `FITPOD_CHROME_BINARY` to its executable and run `node tests/adminSession.browser.mjs`. The test uses a temporary browser profile and local mocked staff endpoints. It does not establish a production Admin session.
