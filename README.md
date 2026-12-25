# FitPod Enterprise Platform

FitPod combines a Node.js and Express API backed by Neon PostgreSQL, a React and Vite web app and a React Native and Expo customer app. Each application has its own package manifest and lockfile.

## Start development

1. Use Git, Node.js 22.16 or a compatible project runtime, and npm. Run `npm ci` separately in `backend`, `web-app` and `customer-mobile` on a new checkout. Keep all three directories together for cross-app tests.
2. Review the three tracked `.env.example` files. Create local `.env` files as needed. Request the approved development database and backend secret configuration from the project owner. The examples are partial. Set `DATABASE_URL` only in the backend using a least-privileged PostgreSQL connection with trusted TLS. Customer sessions need `JWT_SECRET`. Do not copy production credentials, run migrations as part of startup or place secrets in Vite or Expo public variables.
3. Set up trusted HTTPS once. Put a certificate covering localhost and 127.0.0.1 (localhost.pem), its private key (localhost-key.pem) and the issuing CA certificate (ca.pem) in %LOCALAPPDATA%/FitPod/local-https on Windows or ~/FitPod/local-https on macOS/Linux. Keep keys private and outside Git. The existing Windows setup-local-web-tls.ps1 helper is optional and changes user trust. Alternatively export FITPOD_LOCAL_TLS_CERT, FITPOD_LOCAL_TLS_KEY and FITPOD_LOCAL_TLS_CA as absolute paths in both terminals.
4. After the approved database and signing prerequisites are configured, run `npm run dev` from `backend` and `web-app` in separate terminals and open https://localhost:5173. For Expo Web on this Windows host, use `EXPO_PUBLIC_API_URL=https://localhost:5001/api`. Native mobile needs an approved reachable HTTPS hostname, certificate trust and bind/firewall setup; see [local development setup](docs/local-development-setup.md). Do not use an insecure HTTP fallback for real authenticated testing.
5. Read the [web architecture](web-app/docs/architecture.md), [mobile conventions](customer-mobile/README.md) and [native checklist](customer-mobile/NATIVE_RELEASE.md). Work on a personal branch and coordinate changes to shared API contracts with the affected client owners.

## Local Staff access

In the default secure development configuration, port 5000 serves public and mobile HTTP. Staff paths there intentionally return 404. Express also listens on loopback HTTPS port 5001. Vite proxies same-origin `/api` traffic over verified TLS from HTTPS port 5173.

Configure these existing settings in the ignored backend/.env before starting development.

- DATABASE_URL connects the application and Admin identity service to the approved Neon database. JWT_SECRET signs customer tokens.
- STAFF_JWT_SIGNING_KEY signs Admin and Cafe JWTs. Obtain an independent random development key of at least 32 bytes encoded as unpadded base64url. Changing it invalidates existing access tokens.
- FITPOD_SHARED_STAFF_DATABASE_URL enables Staff and management routes. Obtain the restricted runtime connection to the reviewed Neon database from the project owner. The login must inherit fitpod_staff_runtime without owner membership or RLS bypass. Never substitute an owner URL. The reviewed endpoint, branch, migrations and database activation flags still apply. Scheduled booking jobs pause by default with Staff enabled. Coordinate before overriding FITPOD_LOCAL_PAUSE_JOBS.

Open https://localhost:5173/admin/login or https://localhost:5173/staff/login with an active account for that portal. Account passwords and permissions stay in PostgreSQL. A blank Staff connection leaves Staff routes unmounted (404). With a valid deployment the signed-out Staff identity request from the UI returns 401. A 503 can indicate missing database privileges or inactive gates. Keep all connection strings and signing keys out of frontend configuration.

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
- Backend isolated authentication checks use `npm run test:track-b` and `npm run test:track-b42`. For the Staff startup regression, point `FITPOD_STAFF_SESSION_PG_BIN` to a local PostgreSQL 18 bin directory and run `node --test tests/sharedStaffMigration.postgres.test.js` from the backend with OpenSSL available and isolated test configuration.
- The full backend suite requires disposable resources. Follow the [synthetic database procedure](backend/tests/fixtures/bookingBaseline.v1.md) in an isolated checkout. Never use a shared database for transactional fixtures. See the [browser verification guide](web-app/docs/admin-persistent-session-integration.md) for separate Chrome modes.

The customer caf? menu is live, while mobile caf? ordering and checkout remain simulated. Notifications, support and profile editing remain incomplete. Native builds and release behavior require separate verification.
