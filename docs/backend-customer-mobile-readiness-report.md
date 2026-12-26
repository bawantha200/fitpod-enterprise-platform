# Backend and Customer Mobile Readiness Report

**Date:** 2026-12-21 (Asia/Calcutta)
**Repository:** `C:\group project\fitpod-enterprise-platform`
**Branch:** `Prabhashi`

This report records the local state and checks performed for backend, web, Café, and Customer Mobile readiness. No `.env` contents or credential values were inspected or copied. No database was contacted, no SQL was run against a database, and no migration was registered or executed.

## 1. Initial and final Git state

### Initial state for this task

- Branch: `Prabhashi`
- HEAD: `13050a71ccd4e38bdbc655f754deba9c841bc250` (`feat(cafe): add admin category activation controls`)
- `origin/Prabhashi` locally points to the same commit. No fetch was performed.
- Last known `origin/main`: `a5c7fd8cea2df206994431902c95f18c8ec30496`.
- No staged files, no unresolved paths, and no merge in progress.
- Two stashes existed and were left untouched:
  - `stash@{0}` — `WIP Cafe Module 04 before main sync 2026-12-21`
  - `stash@{1}` — `preserve cafeRoutes comment before main merge`
- Initial worktree inventory: 13 modified tracked files and 6 untracked files. All were preserved.

### Final state

- Branch and HEAD are unchanged.
- No staged paths, unresolved paths, commits, pushes, branch switches, or stash operations.
- Final inventory: 15 modified tracked files and 9 untracked files, all unstaged.
- The only additional project changes in this task are:
  - `customer-mobile/.env.example`: its sample API URL now points to local HTTPS for Expo Web, with a note that native devices need a separately approved reachable HTTPS endpoint.
- `customer-mobile/src/config/api.js` and new `src/config/apiUrl.cjs`: removed the silent HTTP fallback, selected local HTTPS for Expo Web, and require an explicitly configured HTTPS URL for native builds.
- `customer-mobile/tests/apiUrl.test.cjs`: added transport URL validation regression coverage.
- `docs/local-development-setup.md`: updated mobile transport guidance to match the HTTPS-only behavior.
  - `docs/backend-customer-mobile-readiness-report.md`: this report.
- All earlier modified and untracked work remains present. The two stashes remain unchanged.

## 1.1 Café ownership inventory

The repository scan found 168 tracked or untracked source/documentation paths whose path includes `cafe` or `Cafe` across the backend, web, mobile, and docs. The complete Café-owned feature roots and their current path counts are:

| Root | Scope | Files |
| --- | --- | ---: |
| `backend/src/modules/cafe/` | Café controllers, repositories, services, validators, router, module index | 15 |
| `backend/` Café-named migrations, rollback, preflight script, docs, and tests | Schema proposal, read-only checks, API/report/RBAC tests | 14 additional paths |
| `web-app/src/customer/features/cafe-storefront/` | Customer menu, cart, checkout, order confirmation/history/tracking | 38 |
| `web-app/src/admin/features/cafe-management/` | Admin menu and category UI, models, adapters, viewmodels | 15 |
| `web-app/src/admin/features/order-management/` | Admin order list and detail | 2 |
| `web-app/src/admin/features/reports/` | Café reporting viewmodel, API, report model/export paths | 18 |
| `web-app/src/staff/features/order-management/` | Staff order screens, viewmodels, transport/tests | 13 |
| `web-app/src/shared/models/cafe/`, `web-app/src/shared/services/cafe/` | Shared order models/adapters plus isolated legacy demo services | 13 |
| `customer-mobile/src/` Café-named paths | Café screens, navigation-facing components, models, services and viewmodels | 40 |

Cross-module composition paths required by Café integration, even though their names do not include “cafe”, are `backend/src/app.js`, `backend/src/config/sharedStaffPortal.js`, `backend/src/modules/staff/routes/operationalStaffRoutes.js`, `backend/src/modules/staff/services/staffPortalService.js`, `backend/src/modules/staff/middleware/requireCafeStaffAuth.js`, `web-app/src/App.jsx`, `web-app/src/routing/AppRoutes.jsx`, `web-app/src/customer/routes.jsx`, `web-app/src/admin/routes.jsx`, `web-app/src/staff/routes.jsx`, `web-app/src/shared/services/api/portalTransport.js`, `customer-mobile/src/navigation/AppNavigator.js`, and `customer-mobile/src/config/api.js`. Shared Staff/auth/RBAC internals remain owned by their respective modules.

Other Café-associated repositories include the two proposed Café schema files under `backend/migrations/` and `backend/database/`, the Café API/report/preflight tests under `backend/test/`, web Café tests under `web-app/tests/` and feature service folders, and mobile API tests under `customer-mobile/test/` and `customer-mobile/tests/`. Root documentation and `.env.example` templates are integration/support files; actual ignored `.env` files are excluded from this inventory and were not inspected.

## 2. Backend architecture and startup

`backend/src/server.js` initializes the Express app and database pool, prepares Group Booking and paid Booking cancellation runtime checks, then opens the standard HTTP listener and, in secure local mode, an HTTPS listener on loopback. After listening, it starts Booking reconciliation on a minute schedule and a Group Booking dispatcher when the group executor is active. The reconciliation path calls deadline recovery, expired-hold release, and ended-booking completion. The dispatcher can process group-booking work. These are Booking-owned operations and may write data. They were not disabled or started in this audit.

The Café router is part of the existing application composition; it does not independently start a server or own a database pool. The backend uses `backend/src/shared/db/db.js` and `databasePoolOptions`. Database pool construction requires `DATABASE_URL`. Secure local web service configuration also requires the TLS certificate/key and Admin signing configuration; local shared Staff runtime is separately gated and uses its restricted Staff database/runtime configuration. Backend `.env.example` includes the relevant variable names, but no actual values were inspected.

Important configuration names include `DATABASE_URL`, `DATABASE_NEON_BRANCH_ID`, `TEST_DATABASE_URL`, `TEST_DATABASE_NEON_BRANCH_ID`, `JWT_SECRET`, `STAFF_JWT_SIGNING_KEY`, `FITPOD_SHARED_STAFF_DATABASE_URL`, and `FITPOD_LOCAL_TLS_CERT`, `FITPOD_LOCAL_TLS_KEY`, `FITPOD_LOCAL_TLS_CA`, and `FITPOD_LOCAL_API_TLS_PORT`. Shared Staff feature-gate variables are optional unless that separately authorized runtime is being enabled. Do not copy credentials into web or mobile public configuration.

Normal backend startup performs Booking schema/runtime preparation and paid-cancellation readiness checks before listening. It may also activate Booking-owned scheduled/dispatch work after startup. The backend was not started because the safe non-production database target is not configured. This avoids running those checks or jobs against the production primary.

## 3. Database configuration and Café migration

The guarded helper `backend/scripts/cafe-schema-preflight.cjs` was run with its documented environment-loading command. It stopped before making a connection and reported missing `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID`. The primary configuration had previously been positively classified by the helper as production. No attempt was made to use it as a development fallback.

Before backend startup or preflight, configure locally through the approved secret channel:

1. `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID` for the approved non-production development target.
2. `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID` for a separate approved non-production test target.
3. Both targets must be positively distinguishable from production and from each other as required by the helper. Keep `sslmode=verify-full` and hostname verification.

The preflight uses identity gates before schema queries, and its test suite covers missing configuration, target separation, branch identity, TLS requirements, production rejection, and no-query-on-identity-failure. Its existing static checks are fixture-based; they do not establish the live schema.

`backend/migrations/20261215_cafe_order_foundation.sql` remains a proposal under `backend/migrations/`, not registered in the application migration workflow and not applied. Without live schema results, compatibility of existing IDs, constraints, defaults, status/order-type values, indexes, historical item snapshots, and effective privileges is unverified. The proposal needs review against the eventual preflight report, especially full-definition idempotency, historical backfill safety and unmatched item handling, lock duration, runtime-versus-migration privileges, and a recovery plan. Do not infer compatibility from `IF NOT EXISTS`, and do not run this migration during backend startup.

## 4. Café implementation and ownership boundaries

The repository contains public menu/category APIs, Admin catalogue operations, Customer order APIs, Staff order operations, Admin orders, and reporting. Web and mobile adapters use actual API contracts; tests use mocks/fixtures where named, so test success does not prove live database behavior.

Mobile checkout changes in the existing worktree remove simulated wallet balance and booking lookups. Payment-method selection remains order context only; the Café flow does not process payments, verify payments, refund, deduct wallet funds, or mark an order paid. Booking persistence is not claimed. Café order creation/confirmation remains subject to the backend and database prerequisites above. Inventory deductions are not introduced.

Authentication remains shared. Admin requests use the existing shared session/transport; Staff uses the established cookie/session and operational RBAC integration. No authentication code was changed for this readiness task.

## 5. TLS, web integration, and local runtime

The durable TLS helper uses a verified OpenSSL configuration adjacent to the installed OpenSSL executable when an inherited `OPENSSL_CONF` is invalid. It applies DACL-only protections to a fresh local directory, verifies permissions before creating key material, validates certificate/key pairing, SANs, trust, and expiry, does not overwrite partial certificate sets, and avoids unnecessary CA imports. Existing TLS material is outside Git under `%LOCALAPPDATA%\FitPod\local-https`.

The local certificate covers `localhost` and `127.0.0.1`; its expiry is 2027-01-19 UTC and its CA expires 2027-01-20 UTC. The setup helper reported the certificate/key valid and trusted for the current Windows user. TLS checks used normal certificate validation; no TLS bypass was used.

Vite is configured for `https://localhost:5173` and proxies `/api` to `https://127.0.0.1:5001` using the local CA with `rejectUnauthorized: true`. Vite remained running on port 5173 (Node/Vite listener PID 2356). A TLS-verified request to `/cafe-order` returned HTTP 200. A request to `/api/cafe/menu` returned HTTP 502 because the backend is not running; therefore no actual Café API response or live menu data was verified.

The Admin routes are registered in the route table. SPA route requests served successfully, but login and protected operations require the backend and a real eligible account. Relevant paths are `/admin/login`, `/admin/cafe/categories`, `/admin/cafe/menu`, `/admin/orders`, and `/admin/reports/cafe`. The Customer Café route is `/cafe-order`.

## 6. Customer Mobile review and runtime

The existing manifest and lockfile use lockfile version 3 and retain the pinned Expo/React Native versions. The installed dependency trees had previously been restored and checked; no installation or dependency upgrade was performed in this task. Expo reported an available patch update (`58.1.1` to `~58.1.4`) and advised that six packages may need attention. This is informational only; no package update was made.

The mobile API client reads `EXPO_PUBLIC_API_URL`; the prior `.env.example` pointed to `https://api.fitpod.com`, which was an inappropriate local-development example. It now shows `https://localhost:5001/api` for Expo Web on this computer. `src/config/apiUrl.cjs` validates configured API URLs as HTTPS-only and rejects credentials, queries, and fragments. Expo Web defaults to the local secure backend URL. Native platforms now fail clearly when no explicit HTTPS URL is configured, rather than silently falling back to HTTP. I did not manually open, print, or inspect the real `customer-mobile/.env`; Expo's normal startup loader reported loading it but printed only environment-variable names. Expo was started with `EXPO_PUBLIC_API_URL=https://localhost:5001/api` set in the child process. The Expo server returned HTTP 200 on `http://localhost:8081` and was bound only to `127.0.0.1` (PID 9044). Its API calls cannot succeed until the secure backend is available.

`docs/group-booking-invitations.md` still contains HTTP Expo API examples owned by Booking. I left that file untouched. Its owner should update the examples to a secure reachable endpoint before using those Booking instructions with the now HTTPS-only mobile API client.

Native mobile is not ready for real API testing. The existing local certificate only covers loopback hostnames, while a physical device needs a reachable hostname/IP with a matching trusted certificate, backend bind/firewall approval, and the corresponding `EXPO_PUBLIC_API_URL`. A phone's `localhost` is the phone itself. Do not use the HTTP development fallback or production API as a substitute.

## 7. Fixes made and errors found

- Corrected stale imports in `web-app/src/cafe/common/utils/reportSections.test.js` to point at the current Admin report CSV and sections modules.
- Updated `web-app/tests/websiteContentIntegration.test.js`: `/cafe` is the dedicated Café redirect, not a CMS website-content record. The test now asserts that redirect and checks the current website pages.
- Updated `customer-mobile/.env.example` to show the secure local Expo Web API target, not the production API URL.
- The TLS helper already present in the worktree was exercised successfully; no certificate or key was overwritten.
- Backend startup remains blocked by missing approved non-production DB configuration. This is an external configuration prerequisite, not an application test failure.
- The headless Edge screenshot attempt failed before rendering due to local Edge OS/GPU/crypto restrictions. A browser automation package is not installed. No full interactive browser walkthrough is claimed.
- Expo emitted a non-blocking patch-version advisory and Node color-environment warnings. Neither caused the app server startup check to fail.

## 8. Verification results

| Check | Result | Meaning |
| --- | --- | --- |
| Web Café-focused tests | 36 passed, 0 failed | Adapter/model/viewmodel-focused automated tests; fixtures/mocks where tests specify them. |
| Full web tests | 149 passed, 0 failed | Automated suite. |
| Backend Café/order/report/preflight tests | 43 passed, 0 failed | Database behavior mocked or fixture-only; no live database. |
| Customer Mobile tests | 90 passed, 0 failed | Automated unit/architecture tests, including 5 new API URL security tests. |
| Customer Mobile lint | Passed: 137 files parsed, 605 static references checked | Static source check. |
| Full web lint | Passed | ESLint. |
| Web production build | Passed | Vite build to a temporary directory; existing `web-app/dist` was not overwritten. One large-chunk advisory was emitted. |
| `git diff --check` | Passed | Git emitted existing LF-to-CRLF warnings only. |
| Secure Vite `/cafe-order` request | HTTP 200 | Local SPA route is served with certificate validation enabled. |
| Vite `/api/cafe/menu` | HTTP 502 | Backend is not running; live API integration is blocked. |
| Expo Web root | HTTP 200 | Expo Web server starts locally; no backend-backed mobile flow verified. |
| Expo Web bundle | Metro completed bundling 3,318 modules | Startup compilation succeeded; first bundle request timed out while Metro was compiling, then the server served successfully. |
| Database preflight | Stopped before connection | `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID` are missing. |
| Database migration | Not run | Proposal remains unregistered and unapplied. |

## 9. Remaining blockers and next steps

### BLOCKED BY MISSING CONFIGURATION

- Obtain and locally configure an approved non-production primary development target (`DATABASE_URL`, `DATABASE_NEON_BRANCH_ID`) and a distinct non-production preflight/test target (`TEST_DATABASE_URL`, `TEST_DATABASE_NEON_BRANCH_ID`). The database owner must provide the rotated credential privately; do not share it in chat.
- Then run the guarded read-only Café preflight and compare its evidence with every relevant repository query and migration assumption.

### REQUIRES EXTERNAL OPERATIONAL DECISION

- Confirm the approved target and least-privileged roles with the database owner before backend startup. Startup performs Booking-owned schema checks and can activate Booking background work after listen; verify those operations are safe against the approved non-production target.
- After the preflight, review the exact migration/DDL, migration role, locking/backfill, and recovery plan. Obtain explicit approval before any migration execution.
- Obtain a secure native-mobile connectivity decision (host/SAN, trust chain, bind/firewall scope, and API URL) from the relevant platform/API owners.

### FIXED BUT NOT LIVE-VERIFIED

- Web and Expo Web servers can serve local UI shells; backend APIs, Customer authentication, order creation, Admin CRUD/reporting, Staff workflows, and database-backed mobile order history remain unverified until backend/database prerequisites are met.
- No full browser click-through was completed. After backend readiness, open the listed routes, perform the Customer menu/cart/order/history workflow, then verify Admin and Staff with real accounts and the existing session systems.

## 10. Exact local start sequence after prerequisites

1. Confirm `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID` are the owner-approved non-production target. Confirm all four DB identity/branch settings and `sslmode=verify-full` before starting.
2. Run the read-only Café schema preflight; stop on any identity or TLS mismatch.
3. Review preflight findings and migration safety. Do not apply DDL until the exact target and exact migration operations have been separately approved.
4. Confirm the required backend signing configuration by variable name only, the TLS helper's certificate state, and the safety of startup jobs for that non-production target.
5. Start backend with `npm run dev` from `backend`; verify the HTTP listener and HTTPS port 5001 without disabling TLS or authentication.
6. Start web with `npm run dev` from `web-app`; open `https://localhost:5173/cafe-order`, then verify `/api/cafe/menu` through the proxy.
7. For Expo Web, use `EXPO_PUBLIC_API_URL=https://localhost:5001/api` in the local process and `npm run web` from `customer-mobile`. For native devices, wait for the approved secure device-access setup.
8. Perform live Customer/Admin/Staff API/UI checks only after the real target, account, role, and required migrations are legitimately available.

No files were staged, committed, or pushed for this report.
