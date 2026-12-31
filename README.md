# FitPod Enterprise Platform

FitPod combines a Node.js and Express API backed by Neon PostgreSQL, a React and Vite web app and a React Native and Expo customer app. Each application has its own package manifest and lockfile.

## Start development

Get the approved development environment files from the project lead and place them in `backend/.env`, `web-app/.env` and `customer-mobile/.env`. Run `npm ci` separately in each application. Start the backend and web app with `npm run dev` and the mobile app with `npm start`.

See the [local setup guide](docs/local-development-setup.md) for localhost HTTPS and optional Android USB. See the [database guide](backend/docs/local-development-database.md) for the four runtime roles and Admin Phase 02 compatibility.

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
