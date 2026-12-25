# FitPod Café Module 04 — Technical Handover

**Inspection date:** 2026-12-21 (Asia/Calcutta)
**Repository:** `fitpod-enterprise-platform`
**Local path:** `C:\group project\fitpod-enterprise-platform`
**Branch:** `Prabhashi`

This report reflects the current source tree and local Git tracking information. No fetch was performed, no database was contacted, no migration was run, and no source or Git state was changed for this report. One new Markdown file (this report) is being added.

## 1. Project Overview

FitPod is a modular monolith with an Express/PostgreSQL backend, a React/Vite web application, and an Expo/React Native customer application. Café Module 04 currently includes public catalogue reads, Admin catalogue management, Customer orders, Staff order operations, Admin order management and reports. The real database-backed runtime remains blocked until a confirmed non-production database target is locally configured and its startup behavior is approved.

Primary current architecture locations:

| Area | Current paths |
| --- | --- |
| Café backend | `backend/src/modules/cafe/` |
| Staff operational composition | `backend/src/modules/staff/routes/operationalStaffRoutes.js`, `backend/src/config/sharedStaffPortal.js`, `backend/src/app.js` |
| Web Customer Café | `web-app/src/customer/features/cafe-storefront/` |
| Web Admin Café catalogue | `web-app/src/admin/features/cafe-management/` |
| Web Admin Café orders/reports | `web-app/src/admin/features/order-management/`, `web-app/src/admin/features/reports/` |
| Web Staff Café orders | `web-app/src/staff/features/order-management/` |
| Mobile Café | `customer-mobile/src/models/cafe*`, `services/cafe*`, `viewmodels/useCafe*`, `views/screens/Cafe*` |
| Local development guide | `docs/local-development-setup.md` (untracked) |

## 2. Git Branch and Remote Status

### Current state

| Item | Finding |
| --- | --- |
| Current branch | `Prabhashi` |
| HEAD | `13050a71ccd4e38bdbc655f754deba9c841bc250` — `feat(cafe): add admin category activation controls` |
| Upstream | `origin/Prabhashi` |
| HEAD vs `origin/Prabhashi` | 0 ahead / 0 behind; both point to `13050a71ccd4e38bdbc655f754deba9c841bc250` |
| HEAD vs last known `origin/main` | 2 commits ahead / 0 behind; last known `origin/main` is `a5c7fd8cea2df206994431902c95f18c8ec30496` |
| Staged files | None |
| Unmerged paths / merge in progress | None; no `MERGE_HEAD` was present |
| Remote URL | GitHub HTTPS origin: `https://github.com/bawantha200/fitpod-enterprise-platform.git` |

The local `origin/Prabhashi` reflog records an **update by push** to `13050a7` at 2026-12-21 19:10 +05:30. Therefore every commit reachable from the current HEAD is present in the latest locally known `origin/Prabhashi` reference. This is local tracking evidence, not a fresh network verification.

The local `origin/main` reflog records a fetch at 2026-12-21 18:27 +05:30, followed by a local fast-forward integration at 18:31. No later fetch was performed during this handover. The actual remote may have advanced since then. The reflog proves a fetch and fast-forward, but does not prove that a `git pull` command was used. Before another main integration, protect the local work, fetch, and compare again.

### Worktree inventory

There are **11 modified tracked files**, all unstaged, and **6 untracked files** after this report was created (5 pre-existing untracked files plus this report). There are no staged paths. No `.env` path is tracked or staged; the local `.env` paths are covered by `.gitignore` rules. Environment contents were not inspected.

| State | Exact path | Current change/purpose |
| --- | --- | --- |
| Modified, unstaged | `README.md` | Replaces the earlier HTTP mobile example with the secure local HTTPS API guidance and links the local setup guide. |
| Modified, unstaged | `backend/.env.example` | Adds blank names for primary/test Neon branch metadata and Café read-only preflight target settings. No credentials are present. |
| Modified, unstaged | `backend/docs/cafe-orders-foundation.md` | Expanded assumptions, preflight plan, migration safety/registration discussion, payment/booking boundaries, and startup jobs ownership. |
| Modified, unstaged | `backend/migrations/20261215_cafe_order_foundation.sql` | Revised **proposal** for current Module 04 fields/status/snapshot behavior. Not registered or applied; see Section 8. |
| Modified, unstaged | `backend/scripts/setup-local-web-tls.ps1` | Durable OpenSSL config selection, protected DACL checks, certificate/key verification, expiry handling, and idempotent user-root CA import. |
| Modified, unstaged | `backend/src/modules/cafe/repositories/cafeReportRepository.js` | Maps report order/status filters to uppercase DB values, joins customer profiles to users, and keeps sales based on selling-price snapshots. |
| Modified, unstaged | `backend/src/modules/cafe/repositories/cafeRepository.js` | Checks historical `order_items.category_id` references before deleting a category. |
| Modified, unstaged | `backend/test/cafeReportsApi.test.js` | Adds assertions for the current uppercase values and profile join. |
| Modified, unstaged | `customer-mobile/src/viewmodels/useCafeCheckoutViewModel.js` | Removes fake wallet balance and booking lookups; pickup/payment selection is context for review/order only. |
| Modified, unstaged | `customer-mobile/src/views/components/CafePaymentMethodModal.js` | Labels payment choices as order context; no payment execution. |
| Modified, unstaged | `customer-mobile/src/views/screens/CafeCartScreen.js` | Removes misleading booking-linked pickup UI and changes “Review & Pay” to “Review order.” |
| Untracked | `backend/docs/cafe-database-preflight-blocked-2026-12-21.md` | Records that live preflight stopped before connection due missing separate test-target settings. |
| Untracked | `backend/scripts/cafe-schema-preflight.cjs` | Guarded read-only Café schema/identity preflight helper. |
| Untracked | `backend/test/cafeDatabasePreflight.test.cjs` | Fixture-only target/TLS/identity-gate tests. |
| Untracked | `backend/test/cafeSchemaCompatibility.test.js` | Static checks of selected migration assumptions; not a live schema test. |
| Untracked | `docs/local-development-setup.md` | Setup instructions for HTTPS, backend/web startup, database prerequisites, and native mobile networking. |
| Untracked | `docs/cafe-module-04-technical-handover.md` | This handover report, created during the inspection. |

No changed file is marked deleted. These working-tree changes must not be overwritten while the teammate addresses startup. They are not in the current branch commit and will not be included in a normal push until separately staged and committed.

### Stashes

Two stash entries remain untouched:

| Stash | Description/evidence |
| --- | --- |
| `stash@{0}` — `WIP Cafe Module 04 before main sync 2026-12-21` | 14-file Café worktree snapshot. Its stat includes the Café foundation/docs, repositories and report tests, mobile checkout files, Admin category files, and storefront component/test files. It overlaps current restored work. Do not apply over the current tree without a deliberate conflict review. |
| `stash@{1}` — `preserve cafeRoutes comment before main merge` | One-line `backend/src/routes/cafeRoutes.js` change. It is preserved; no apply/drop was performed in this handover. |

Committed/pushed means a commit is in Git history and the branch was pushed; committed but not pushed means it exists only locally relative to the remote; modified means a tracked file differs in the worktree; untracked means Git does not yet track the file; stashed means a separate Git stash snapshot, not part of the current branch tree or a push.

## 3. Work Already Committed and Pushed

The current local tracking ref for `origin/Prabhashi` equals HEAD and its reflog says “update by push” at 19:10 on 2026-12-21. The following Module 04 commits are ancestors of that ref and are therefore confirmed present in the locally known pushed branch. The latest remote ref was not fetched during this handover.

| Commit | Message | Included scope / representative paths | Push evidence |
| --- | --- | --- | --- |
| `13050a71` | `feat(cafe): add admin category activation controls` | `web-app/src/admin/features/cafe-management/viewmodels/useCategoriesViewModel.js`; `.../views/pages/AdminCategoriesPage.jsx` | Ancestor of remote ref equal to HEAD; remote reflog update-by-push. |
| `1fb68780` | `fix(cafe): resolve customer order component imports` | Customer `OrderListCard.jsx`, `PaymentMethodDialog.jsx`, and `web-app/tests/cafeOrdering.test.js` | Same evidence. |
| `4957cbe1` | `chore(cafe): preserve legacy ordering demo flow` | `web-app/src/cafe/common/constants/demoCustomer.js` and legacy mock `cafeOrderService`, `cafeBookingService`, `cafePaymentService`, `cafeWalletService` | Same evidence. Demo-only services, not real integrations. |
| `c9c8d410` | `chore(cafe): align demo fixtures with menu reference` | Admin Categories page, `cafeCategory.js`, `mockMenu.js`, `mockOrders.js`, `mockReportOrders.js`, `cafeMenuService.js`, `QuantityStepper.jsx` | Same evidence. |
| `30111a34` | `feat(cafe): add customer web ordering` | Original `web-app/src/cafe/customer/` route, pages, viewmodels, cart stores/models and related settings/time/order models | Same evidence; main later moved the storefront to `src/customer/features/cafe-storefront/`. |
| `3e7d7ea0` | `feat(cafe): add admin order routes` | Admin order list/detail route hunks in the original Cafe router | Same evidence; later adapted into modular Café routes. |
| `10e52806` | `feat(cafe): add admin reporting API` | Café report controller/service/validator/repository/test and Admin report adapter/viewmodel/page/export/model helpers | Same evidence. |
| `926070bf` | `feat(cafe): connect staff and admin order management` | Original Café Admin/Staff order viewmodels, API factory, walk-in menu adapter/tests and order screens | Same evidence; later adapted to modular web/Staff architecture. |
| `eae2e611` | `feat(cafe): connect customer mobile ordering` | Mobile order API, viewmodels, order screens, model and API tests | Same evidence. |
| `5574951d` | `feat(cafe): add backend order foundation` | Order controller/service/validator/repository/API tests and proposal SQL/docs | Same evidence; SQL remains unapplied. |
| `9e3cab2f` | `feat(cafe): integrate shared customer menu API` | Web Customer menu adapter/viewmodel/components and mobile menu API/card/detail/test files | Same evidence. |
| `6112abbe` | `feat(cafe): integrate shared admin authentication` | Shared Admin Café adapter/session bridge and initial route/auth integration tests | Same evidence; uses shared auth rather than a new Café login. |
| `efcc19b8` | `feat(cafe): add category and menu API` | Initial backend Café controller/service/repository/validators/routes/tests and app mount | Same evidence; later main reorganized it under `backend/src/modules/cafe/`. |
| `6dd05246` | `feat(cafe): refine staff and menu layouts` | Initial Café Admin/Staff web pages and components | Same evidence. |
| `7623a7f4` | `feat(cafe): integrate customer ordering routes` | Initial `web-app/src/App.jsx` route integration | Same evidence; current route is under the newer Customer route table. |
| `8c040922` | `refactor(cafe): move mobile cafe into the app folder layout and remove cash payment` | Mobile Cafe model/service/viewmodel/screen/navigation structure | Same evidence. |

Other Café-related commits already in the merged history (also reachable from the pushed branch) include:

| Commit | Message | File scope/function |
| --- | --- | --- |
| `50b3c076` | `Update OrderListCard.jsx` | Customer storefront order-card change in `web-app/src/customer/features/cafe-storefront/`. |
| `e8fdaa97` | `Merge pull request #18 from bawantha200/Prabhashi` | Merge containing early Café branch work. |
| `64c05be5` | `feat(cafe): add cafe portal skeleton with role-based layout and routes` | Original `web-app/src/cafe/` routes, Admin/Staff pages, session/layout and role UI. |
| `368f4246` | `feat(cafe): add incoming orders screen with accept, reject and status updates` | Mock order lifecycle, status badge, Staff incoming-orders viewmodel and UI. |
| `af5396b8` | `feat(cafe): require customer name for walk-in orders` | Mock/menu/order service and Staff walk-in model/UI. |
| `1e0b263b` | `feat(cafe): add staff order history with filters, search and shared details panel` | Staff order history viewmodel/page and common order models/details. |
| `a3b31fe2` | `feat(cafe): add admin menu item management with availability and remove` | Admin menu item form/details/availability and mock service. |
| `aa8712b7` | `feat(cafe): add admin category management with remove protection` | Admin category viewmodel/dialogs/page and menu service. |
| `331d75cf` | `feat(cafe): add admin all orders page with summary, search and filters` | Original Admin order list, filters, table and mock order service. |
| `1bd89622` | `feat(cafe): add admin reports with periods, filters, charts and CSV export` | Original Admin report screens, viewmodel, chart pieces and mock report service. |
| `7ec47410` | `feat(cafe): add PDF and Word export to admin reports` | `web-app` package manifests/lockfile and original report exporters. |
| `d48a0fb2` | `feat(cafe): add mobile cafe menu, cart, checkout and order tracking` | Original mobile Café feature tree and navigation. |
| `37f53028` | `feat(cafe): add mobile review and pay, order success, my orders and image support` | Original mobile review/success/history screens and mock order/payment services. |
| `61a62934` | `Merge pull request #21 from bawantha200/Subodha` | Merge containing the following Module 05 Café inventory UI contribution. |
| `e0b26d12` | `add Module 05 cafe inventory and profit analysis staff dashboard (web-app UI)` | `web-app/src/cafe-inventory/` demo inventory/profit UI. Module 05 ownership; not part of Module 04 order processing. |

## 4. Current Uncommitted and Unpushed Changes

The exact 11 modified and 6 untracked files are listed in Section 2. None are staged. They are not included in the pushed branch. The two stashes are preserved separately and are also not included in the branch push.

The teammate should treat these as protected local work. In particular:

- The TLS helper and local setup documentation are shared development-environment changes. Coordinate before changing TLS paths, local ports, or API URL assumptions.
- `backend/migrations/20261215_cafe_order_foundation.sql`, both Café repositories, the report test, and schema/preflight tests are Café-owned database work. Do not “fix” them against a different database without comparing evidence; the proposal has not been run.
- The three mobile checkout files are Café-owned, unfinished work separating order placement from fake payment/booking behavior. Preserve them; the mobile flow should not be restored to the fake wallet/PayHere path.
- `backend/.env.example` and docs contain configuration names/instructions only. Never replace local `.env` files with templates or copy credentials into Git.

## 5. Café Module 04 — Completed Functionality

“Completed” here means implemented and covered by local unit/API tests, not confirmed against the current Neon database. Live DB-backed behavior is blocked.

### Customer web storefront

- Current route table is `web-app/src/customer/routes.jsx`: legacy `/cafe` page remains, while `/cafe-order/*` hosts the Customer ordering route tree. The tree is in `web-app/src/customer/features/cafe-storefront/`.
- Menu/category data uses public `GET /api/cafe/menu` and `GET /api/cafe/categories` through `cafeCustomerMenuApi.js`; DTO mapping preserves database UUIDs, selling prices, image URLs and availability. No mock fallback is used by this production adapter.
- Menu screen supports categories/search/filtering, item detail, image display and availability-aware add-to-cart. Cart helpers/store keep item UUID, quantity and selling price display data; the server remains authoritative for submission totals.
- Checkout collects pickup time, note and payment method as context. Customer confirmation calls the order API; it does not charge a wallet or payment provider. The response includes server total, order reference and pending state; success/history/tracking use authenticated order APIs and poll while the order is active.
- Customer ownership is enforced by backend order queries, not only frontend route visibility. There is no Customer cancellation API because payment/refund coordination is not agreed.

### Admin Café

- Current Admin catalogue pages are under `web-app/src/admin/features/cafe-management/`. The API adapter uses shared authenticated Admin session transport with the `cafe` namespace; no Café token storage or second login is present.
- Category list/create/update/activate/deactivate/delete and menu-item list/detail/create/update/availability/soft-delete map to backend routes. Item forms map UI `price` to backend `sellingPrice`, use `imageUrl`, and no longer require unsupported `sizeMl` in the Admin adapter.
- The Admin order viewmodel/page use backend list/detail APIs with filters/pagination; status mutations remain Staff operations. Reports are loaded from the Café reporting API with date/period, category and source filters. CSV/PDF/Word exporters use the loaded report object, not generated report totals.
- Backend Admin Café routes are grouped behind `requireAdminAuth`. Admin role-wide route access remains the chosen contract; no new fine-grained Admin permission system was added.

### Staff Café

- `web-app/src/staff/features/order-management/` uses `staffRequest`, preserving the existing HttpOnly cookie session. The Staff walk-in menu adapter reads the public menu API and filters unavailable/deleted/inactive-category items, so walk-in submission sends real menu UUIDs and quantities.
- Backend Staff order endpoints are composed into the operational Staff router at `/api/staff/cafe/orders`, detail, walk-in and status paths. Each server request checks the shared Staff session and granular RBAC grants (`cafe.orders.read`, `create_walk_in`, and transition-specific accept/reject/prepare/mark_ready/complete).
- The status service enforces transitions and writes status history. Staff cancellation is rejected pending payment coordination. Static/API tests exist; live route activation still depends on the Staff RBAC migration being applied in an approved environment.

### Backend/API

Current Café module files are under `backend/src/modules/cafe/`: controllers, services, repositories, validators, `routes/cafeRoutes.js`, and `index.js`. `backend/src/app.js` mounts one Café router at `/api/cafe`.

Public menu/category reads remain public. Admin category/item operations are Admin-protected. Customer order create/list/detail use `requireCustomerAuth`, with ownership-scoped reads. Staff operations are mounted through the existing Staff operational router, not a second auth mechanism. Order creation validates item UUIDs/quantities, locks/re-reads available catalogue prices, calculates totals server-side, writes item selling-price snapshots and starts Customer orders pending / Staff walk-ins accepted. API response DTOs expose lower-case lifecycle values while repository SQL maps to the DB values expected by the current proposal.

Admin reports use SQL aggregates and completed-order sales based on `unit_price * quantity`; they do not calculate cost, profit or margin and do not read `unit_cost`/`total_cost`. Reporting queries and all order queries use bound parameters.

## 6. Café Module 04 — Remaining Functionality

| Item | Status | Blocker/next condition |
| --- | --- | --- |
| Real Neon schema validation and API persistence | **Blocked by environment/database** | Approved non-production target settings and owner-authorized read-only preflight are missing. |
| Café order migration deployment | **Proposed, not registered or applied** | Must reconcile against live preflight findings, strengthen object-definition idempotency, agree migration role/recovery/window and get explicit apply approval. |
| Staff Café order RBAC runtime activation | **Implemented, live-unverified** | `20261222_staff_cafe_order_rbac.sql` has an associated manifest/rollback/tests; it was reported unapplied. Runtime gate refuses Staff Café route activation until the shared Staff RBAC state is ready. |
| Payment authorization, settlement, wallet deduction/refund and payment verification | **Not implemented by Module 04** | Payment owner must define the Confirm Order/payment callback/idempotency/failure/cancellation/refund contract. |
| Customer order cancellation | **Not exposed** | Wait for Payment coordination so cancellation cannot bypass payment/refund rules. |
| Booking association | **Not persisted** | Orders store pickup time only. No approved booking foreign key/API contract exists. |
| Inventory deductions/costing | **Not implemented by Module 04** | Module 05 owns stock/ingredients/cost source. Existing cost defaults are not authoritative cost values. |
| Menu image file upload/storage | **Not implemented** | Backend accepts/displays image URLs; no Café upload/storage endpoint was found. A storage owner/service contract is needed. |
| Actual Admin/Staff/Customer browser flow against approved DB | **Blocked** | Requires non-production DB and expected startup checks/job behavior. |
| Native mobile against secure API | **Partially blocked** | Need approved device-reachable HTTPS hostname, certificate SAN/trust, bind/firewall and Expo API URL. Current backend HTTPS binds loopback. |
| Web report section unit test | **One stale test fails** | `web-app/src/cafe/common/utils/reportSections.test.js` imports an absent old `./reportCsv.js`; current implementation is `web-app/src/admin/features/reports/services/reportCsv.js`. |

## 7. Backend and Local Environment Problems

### HTTPS/certificates

The original OpenSSL failure was caused by an inherited `OPENSSL_CONF` pointing at a missing PostgreSQL ODBC path (`C:\Program Files\PostgreSQL\psqlODBC\etc\openssl.cnf`). The revised uncommitted helper selects and probes an OpenSSL config adjacent to the chosen executable and restores the prior process-scoped setting afterward.

The script also avoids the earlier Windows SACL/`SeSecurityPrivilege` issue by setting/verifying a protected DACL on a fresh TLS folder. It checks key/certificate pairing, localhost and loopback-IP names, expiry, private-key ACL, and imports the CA only if its thumbprint is not in the current user’s Trusted Root store. It refuses to overwrite partial/existing certificate sets. Files are intended under `%LOCALAPPDATA%\FitPod\local-https`, outside Git.

Earlier setup output in this work session reported a generated/trusted local certificate set and valid names/key pairing; the recorded server certificate expiry was 2027-01-19 and CA expiry 2027-01-20. **Current re-verification was not possible:** the current execution context got Windows “Access is denied” while probing individual files in that local TLS directory. This is not evidence the files are absent. The certificate folder exists, but its file-level status/trust/expiry should be checked by the Windows account that owns its DACL. Keep validation enabled.

### Backend

`npm run dev` in `backend` runs `src/server.js --local-development`. Secure local mode expects the local certificate/key, `DATABASE_URL`, customer signing setup, and `STAFF_JWT_SIGNING_KEY`. It serves normal HTTP on the default port 5000 and secure Admin/Staff/Café API traffic on loopback HTTPS port 5001. The request to start the backend was not performed in this handover.

Before listening, server startup calls Booking-owned `prepareGroupBookingRuntime` (catalogue/schema `SELECT` checks) and Booking/Payment `preparePaidBookingCancellationRuntime` (refund/Wallet schema metadata checks unless explicitly disabled). After listening, Booking lifecycle cron work runs each minute and can release holds/complete bookings; a group settlement dispatcher can write workflow/payment/wallet state when enabled. These are not Café jobs. Do not suppress them as a Café shortcut; agree the target and normal job behavior with Booking/Payment owners.

### Web/Vite

`web-app` uses HTTPS `https://localhost:5173`, strict port, and proxies `/api` to `https://127.0.0.1:5001` with a trusted CA and certificate/hostname validation. Historical `/api/cafe/menu` HTTP 502 was consistent with Vite being active while the backend HTTPS listener on 5001 was not available; it was not evidence the Café API itself returned an error. During this handover, no listener was found on ports 5000, 5001, 5173, 8081 or 8096, so neither Vite nor backend was currently running. No live Café API connectivity is verified.

### Mobile

The project manifest/lockfile pin Expo `~58.1.1` (installed 58.1.1), React `19.3.0`, React Native `0.88.1`. `node_modules` exists in all three projects; `npm ls --depth=0` was healthy for backend/web and the mobile top-level Expo/React packages resolved. Prior setup work restored mobile using the existing lockfile; no dependency reinstall was done for this report.

`customer-mobile/src/config/api.js` uses `EXPO_PUBLIC_API_URL` if set, otherwise defaults to HTTP localhost/device-host port 5000. That fallback is not appropriate for real secure authenticated Café testing. The local guide documents `https://localhost:5001/api` for Expo Web on the same host. Native device use needs a separate approved TLS/network arrangement: the current certificate names localhost and 127.0.0.1, and the backend HTTPS listener binds loopback only. Prior Expo compatibility check failed with a network `AggregateError`/`EACCES`; that was a network-access limitation, not evidence of incompatible pinned versions.

## 8. Database and Migration Status

### Why preflight did not connect

The configured primary target was rejected by the helper as the known production endpoint/branch. The separate non-production variables `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID` were missing from the process environment used by the prior invocation. The helper therefore stopped before connection. No TLS handshake, SQL, schema query, aggregate, or privilege check was performed. No customer-identifying data was read.

The local primary comparison uses `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID`; the test connection uses only `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID`. From `backend/`, Node loads `backend/.env` for the helper with:

```powershell
node --env-file-if-exists=.env scripts/cafe-schema-preflight.cjs
```

Process environment overrides the local file. The owner must privately provide the exact non-production Neon endpoint/database/branch and rotated credential; configure only the names in the local ignored `backend/.env`. `TEST_DATABASE_URL` must use `sslmode=verify-full`. Do not copy production credentials or enter URLs in a command line/chat. The database owner should independently confirm the primary branch ID paired with the existing `DATABASE_URL`.

The helper validates the configured test endpoint/branch is distinct from primary and rejects the known production identifiers. Shared pg settings require TLS certificate validation; node-postgres supplies the hostname for TLS identity checks. After TLS, the first SQL statement checks database/current principal, Neon branch and endpoint IDs, server/replica state and read-only transaction state. Schema/data inspection happens only after those match.

After a successful target check, the helper collects relation sizes/kinds; columns/types/defaults/identity; PK/unique/check/FK definitions and validation state; indexes and validity; runtime privilege metadata; UUID function/schema rights; and aggregate-only compatibility checks for statuses/order types, number uniqueness, profile links, menu/category references and historical order-item snapshots. It avoids customer names, phone numbers and notes. It does not yet verify a separately named migration principal; this is called out in the report/helper notes and must be added or checked with an approved migration-role plan.

### Schema assumptions and migration proposal

The application assumes `cafe_categories`, `cafe_items`, `cafe_orders`, `order_items`, `customer_profiles`, `staff_profiles` and `users`. It relies on profile IDs (and unique profile `user_id` mapping), UUID keys/defaults, menu availability/deleted/category fields, order/customer/staff/type/status/amount/timestamps and order-item selling-price/quantity/order/item fields. These are code-derived assumptions and earlier schema-export references, **not a verified current live schema**.

The revised uncommitted proposal adds:

- `cafe_orders.order_number` as `bigint GENERATED BY DEFAULT AS IDENTITY` plus unique constraint.
- `cafe_orders.payment_method`, `pickup_at`, and `notes`.
- UUID default adjustments for item/order-item IDs.
- `order_items.item_name` and `category_id` snapshots, backfilled only where the referenced item is still retained.
- A status check for uppercase lifecycle values and `cafe_order_status_history` with an order/time index; actor UUID remains without an FK pending identity contract confirmation.
- A historical category snapshot FK with `ON DELETE RESTRICT` and existing-cost comments; Module 04 does not compute costs.

No DDL was executed. The proposal is not registered in the app startup or a generic migration runner. Existing Auth/Staff migration workflows are narrowly owned and should not accept Café schema migration entries. The documented future approach is a Café-owned immutable SQL file, SHA-256 manifest and guarded runner, with registration separate from execution. None has been created/registered as a completed database migration.

Key proposal risks still require live evidence and/or correction:

1. Existing status/order-type values and constraint definitions are unknown. Existing lowercase/legacy values could fail the proposed status check or be filtered out by reports.
2. Several name-based/`IF NOT EXISTS` checks do not verify exact definitions; an already named object may be incompatible. Existing table/column shapes also need explicit type/definition checks.
3. Identity/unique/check/FK changes and historical item backfill may scan/lock tables. Backfill is unbatched. Table sizes and contention impact are unknown.
4. Rows whose menu item no longer exists cannot be backfilled by the current join and can retain NULL snapshots; reporting fallback from current menu rows may not reconstruct deleted history. Define/report unmatched cases before migration.
5. Cost defaults/nullability are not live verified. Module 04 must not turn default-zero costs into real costs or margins.
6. Runtime/migration effective privileges and UUID generation availability are unverified. Keep migration-role privileges separate from runtime privileges.
7. No post-commit rollback/recovery file exists for this Café foundation proposal. A forward-recovery/backup and data-preserving rollback strategy is required.

Migration execution requires a separate explicit approval after the read-only preflight and correction review. Do not start the backend as a substitute for that preflight; ordinary backend startup performs other module-owned checks/jobs.

## 9. Customer Mobile Status

The existing screens cover Café menu/item details, cart, pickup selection, review/order confirmation, success, order list and tracking. Menu and order API adapters use backend routes and authenticated customer API client. API tests check mapping and failures. The current uncommitted checkout edits remove fake booking-time linkage and wallet balance decisions; payment selection is retained only as context. Successful order creation does not mean paid, and the response remains pending.

The current mobile suite passed **85/85** and mobile lint parsed **135 files / 602 static references** in this handover. Expo/package versions resolved from the lockfile, but no Expo process or device connection was started. Native API hostname/trust remains unresolved as described above.

## 10. Tests and Verification Results

| Command/check | Result | Scope/limitation |
| --- | --- | --- |
| Backend Café API/order/report/Staff/RBAC/preflight/schema tests: `node --test test/cafeApi.test.js test/cafeOrdersApi.test.js test/cafeReportsApi.test.js test/operationalCafeOrders.test.cjs test/cafeStaffRbacMigration.test.cjs test/cafeDatabasePreflight.test.cjs test/cafeSchemaCompatibility.test.js` | **43 passed, 0 failed** | `DATABASE_URL` was set only in the child test process to a synthetic loopback fixture for pool construction; tests mock DB operations. No DB connection was made. |
| Web focused Café set: Customer ordering, Customer menu/order APIs, Admin API, Staff API/walk-in, shared order API/model and report-section tests | **34 passed, 1 failed** | Failure: `web-app/src/cafe/common/utils/reportSections.test.js` cannot import `web-app/src/cafe/common/utils/reportCsv.js`. Current exporter is under Admin Reports services. The test appears stale after route/module reorganization. |
| Targeted web ESLint | **Passed** | Corrected invocation from `web-app` used local `eslint.cmd`; an initial npm-exec invocation used the wrong working directory and was not a source error. |
| Mobile `npm.cmd test --prefix customer-mobile` | **85 passed, 0 failed** | Local test suite; no production DB or provider operation. |
| Mobile `npm.cmd run lint --prefix customer-mobile` | **Passed** | 135 files parsed, 602 static references checked. |
| `node --check backend/scripts/cafe-schema-preflight.cjs` | **Passed** | Syntax only. |
| Preflight + compatibility focused tests | **12 passed, 0 failed** | Synthetic fixture identity tests; no database. Included in backend 43-test run. |
| `git diff --check` | **Passed** | Git printed only the expected LF-to-CRLF warning for `backend/scripts/setup-local-web-tls.ps1`. |
| Web production build | **Not rerun in this handover** | Stage 9C was previously reported as passing; this report does not treat that as a fresh build result. The current test-only missing import is separate from the production exporter location, but build should be rerun after the stale test is corrected. |
| Live DB/preflight/API test | **Not performed** | Missing test-target settings; primary target rejected. |
| Current TLS artifact check | **Could not verify from this execution context** | Windows denied file-level access to the local TLS directory; see Section 7. |

No test in this report is a live Neon integration test.

## 11. Known Risks and Integration Boundaries

- **Payment (Module 03):** Café stores selected payment method as context. Payment owns authorization, charging, settlement, verification, Wallet operations and refunds. Do not call the legacy fake Café payment/wallet services from current production flow. Confirm order/payment sequencing, idempotency, callback authenticity, failures and cancellation/refund semantics with the Payment owner.
- **Inventory (Module 05):** no Café stock decrement or recipe integration exists. Existing `total_cost`/`unit_cost` fields are not computed by Café. The inherited `web-app/src/cafe-inventory/` commit is a separate Module 05 UI/demo contribution.
- **Authentication:** shared Customer/Admin/Staff mechanisms are reused. Admin uses shared session transport; Customer uses shared API client; Staff uses secure HttpOnly cookie and RBAC. No Café login or token persistence should be added. Staff route activation depends on its RBAC migration and shared Staff runtime configuration.
- **Booking (Module 02):** Café persists `pickup_at`, not booking ID. No booking table/FK association is claimed. Booking startup jobs can write data; coordinate local behavior with that owner.
- **Migration:** do not register/apply before live preflight and exact object-definition review. The current proposal is untracked from deployment, despite being a modified tracked worktree file.
- **Legacy demos:** `web-app/src/shared/services/cafe/cafeOrderService.js` still imports fake booking/payment/wallet services; its known report service consumer should be checked before removal. `customer-mobile/src/services/cafeOrderService.js` similarly contains in-memory mock lifecycle/charge/refund behavior. Current production Customer order adapters use `cafeOrderApi` instead. Do not describe legacy services as real integrations.
- **Report test:** one stale import currently fails even though the production report exporter is under the new Admin feature structure.

## 12. Recommended Next Steps

1. Preserve this worktree and both stashes; do not reset/clean or replace files with branch versions. If the teammate needs to edit shared setup paths, coordinate first.
2. Have the database owner identify and authorize the exact non-production Neon endpoint/database/branch, read-only role, and rotated credential through the approved private channel. Confirm the primary branch ID separately.
3. Configure the four local names in the ignored backend environment as documented: `DATABASE_URL`, `DATABASE_NEON_BRANCH_ID`, `TEST_DATABASE_URL`, `TEST_DATABASE_NEON_BRANCH_ID`. The test URL must explicitly use `sslmode=verify-full`. Never send values in chat or commit them.
4. Run only `backend/scripts/cafe-schema-preflight.cjs`. Stop on target/TLS/identity mismatch. Review its redacted JSON output and determine if migration query coverage needs an approved migration principal check.
5. Compare every live column/type/default/constraint/index/profile uniqueness/status/order type/legacy snapshot/privilege result to current Café queries and migration. Correct code and DDL only where the verified result supports it. Improve idempotency to verify full definitions and plan unmatched historical menu rows.
6. Agree migration role, checksum manifest/guarded Café runner, runtime-vs-migration privileges, maintenance/backfill strategy, checkpoint and recovery path. Get separate approval before registration and again before DDL execution. Never run the migration in backend startup.
7. Ask the Booking/Payment owner to confirm normal local startup job behavior against that non-production target. Then start backend and web over trusted HTTPS and test real endpoints, auth boundaries and data flow.
8. Coordinate native mobile endpoint hostname, TLS chain/trust, loopback/LAN/USB forwarding and firewall constraints with the platform/auth owner before setting `EXPO_PUBLIC_API_URL`. Do not turn off certificate checks.
9. Correct or replace the stale `reportSections.test.js` import, then rerun web tests, lint and production build. Keep unrelated mock fixture changes separate.
10. Only after review, stage/commit selected work in coherent groups. Current worktree is unstaged; no commit/push was made for it.

## 13. Teammate Handover Notes

### Already implemented — do not duplicate

- Public menu/category APIs and Admin category/menu backend API contracts.
- Shared Admin auth/session integration, shared Customer menu/order API adapters, and Staff cookie/RBAC order transport.
- Backend order/report controllers, services, validators and repositories; Customer/Staff/Admin UI adapters; API tests.
- Local TLS helper changes, Vite HTTPS proxy design, and local setup documentation.
- The read-only Café preflight and fixture tests. Do not replace them with a connection to the production primary.

### Protect these local paths

All 17 worktree entries in Section 2 are unstaged/untracked and should be preserved. The migration/repository/report edits are coordinated with the untracked compatibility tests and docs. The three mobile checkout edits intentionally remove fake wallet and booking behavior. The TLS helper/docs coordinate on the same paths and ports. Both stashes remain separately preserved.

### Safe work and conflict coordination

- It is safe to investigate the stale report test import and propose its correct Admin Reports path; coordinate before changing it because this handover itself is limited to a new document.
- It is safe to verify backend/Web package health without starting services or connecting to a database. Do not use `npm ci` again unless the owner agrees and first preserves lockfile/worktree state.
- Do not modify shared Staff auth/RBAC, Payment, Booking or Inventory behavior as a shortcut. Café-specific integration should use existing transports and module ownership.
- Do not overwrite `backend/migrations/20261215_cafe_order_foundation.sql` or treat it as applied. The report and schema tests intentionally describe a proposal, and actual Neon constraints remain unknown.
- Before integrating any newer main changes, fetch only after preserving this worktree, then compare overlapping files. The current `origin/main` ref is last-known, not guaranteed current.

### Executive summary for teammate

Module 04’s backend, web Customer/Admin/Staff adapters, reports and mobile ordering are implemented and their local mocked/unit tests mostly pass; all current `Prabhashi` commits are present in the locally known pushed branch. The worktree has 11 modified and 6 untracked files, plus two preserved stashes—do not overwrite them. No live Café DB preflight or migration has run: the primary DB is rejected as production and the separate test target names are missing. Current app ports are not running. HTTPS/Vite configuration is in place, but this execution context could not read the local certificate files; the backend also runs Booking-owned startup checks/jobs. Mobile tests/lint pass; a legacy web report test fails on a moved `reportCsv` import. Payment, Wallet, Inventory and Booking associations remain outside Café’s implementation contract.
