# FitPod Enterprise Platform

FitPod combines a Node.js and Express API backed by Neon PostgreSQL, a React and Vite web app and a React Native and Expo customer app. Each application has its own package manifest and lockfile.

## Start development

1. Use Git, Node.js 22.16 or a compatible project runtime, and npm. Run `npm ci` separately in `backend`, `web-app` and `customer-mobile` on a new checkout. Keep all three directories together for cross-app tests.
2. Review the three tracked `.env.example` files. Create local `.env` files as needed. Request the approved development database and backend secret configuration from the project owner. The examples are partial. Set `DATABASE_URL` only in the backend using a least-privileged PostgreSQL connection with trusted TLS. Customer sessions need `JWT_SECRET`. Do not copy production credentials, run migrations as part of startup or place secrets in Vite or Expo public variables.
3. For the Windows HTTPS development workflow, install OpenSSL. From the repository root run `& .\backend\scripts\setup-local-web-tls.ps1` in PowerShell after reviewing its user-level local CA trust change. Run `npm run admin:setup-key` once from `backend` for the dedicated local signing key. Keep certificates, private keys and signing material outside Git.
4. In separate terminals run `npm run dev` from `backend` and `web-app`. Open https://localhost:5173. For mobile run `npm start` from `customer-mobile`. A device needs a reachable API address. For the web simulator, a local example is `EXPO_PUBLIC_API_URL=http://localhost:5000/api`. Use HTTPS for provider flows and release environments.
5. Read the [web architecture](web-app/docs/architecture.md), [mobile conventions](customer-mobile/README.md) and [native checklist](customer-mobile/NATIVE_RELEASE.md). Work on a personal branch and coordinate changes to shared API contracts with the affected client owners.

## Local Staff access

In the default secure development configuration, port 5000 serves public and mobile HTTP. Staff paths there intentionally return 404. Express also listens on loopback HTTPS port 5001. Vite proxies same-origin `/api` traffic over verified TLS from HTTPS port 5173.

Operational Staff access is opt-in. With the option absent or disabled, the operational routes are unmounted and `GET /api/staff/auth/me` returns 404. Authorized Windows operators with the approved Windows Credential Manager entry can set the following in the backend environment and restart the backend.

```dotenv
FITPOD_LOCAL_STAFF_OPERATOR=true
```

Missing operator credentials cause startup to fail. With the operator enabled, the unauthenticated identity request through the web app returns 401. A valid login issues a Secure, HttpOnly session cookie. The server still checks origin, session and permissions. Use the normal Staff UI. Never disable certificate verification or expose the operator database credential to the browser. See [local Staff configuration](backend/src/config/localStaffDevelopment.js).

## API ownership

The [Express composition root](backend/src/app.js) mounts seven modules in a single process. Use each module's `index.js` for cross-module integration. Keep repository internals with their owner and shared infrastructure in `backend/src/shared`.

| Module | Responsibility and API examples |
| --- | --- |
| Customer Identity | Customer login, registration and provider linking under `/api/auth` |
| Staff | Staff and Admin identity, sessions, roles, operational permissions and management |
| Booking | Pods, holds, availability, friends, group invitations, passes and cancellations |
| Payments | Wallet balances, top-ups and provider notification handling |
| Caf? | Customer menu and authorized catalogue operations |
| Website Content | Website content and banners |
| Booking Reporting | Admin booking queries, summaries and exports |

Preserve request and response shapes when changing module internals. For example, booking checkout uses `POST /api/bookings/:bookingId/payhere` and booking verification uses `GET /api/bookings/:bookingId/payhere-status` with the order ID. Wallet top-up verification uses `GET /api/wallet/topups/:orderId`. The server determines payment completion.

## Verification

- Mobile uses `npm test` and `npm run lint` from its own directory.
- Web uses `node --test "tests/*.test.js" "src/**/*.test.js"`, `npm run lint` and `npm run build`.
- Backend isolated authentication checks use `npm run test:track-b` and `npm run test:track-b42`. For the Windows Staff startup regression, point `FITPOD_STAFF_SESSION_PG_BIN` to a local PostgreSQL 18 bin directory and run `node --test tests/sharedStaffMigration.postgres.test.js` from the backend with OpenSSL available and isolated test configuration.
- The full backend suite requires disposable resources. Follow the [synthetic database procedure](backend/tests/fixtures/bookingBaseline.v1.md) in an isolated checkout. Never use a shared database for transactional fixtures. See the [browser verification guide](web-app/docs/admin-persistent-session-integration.md) for separate Chrome modes.

The customer caf? menu is live, while mobile caf? ordering and checkout remain simulated. Notifications, support and profile editing remain incomplete. Native builds and release behavior require separate verification.
