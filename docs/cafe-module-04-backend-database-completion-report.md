# Café Module 04 Backend and Database Completion Report

**Date:** 2026-12-22
**Branch:** `Prabhashi`
**Scope:** Café-owned backend, database proposal, static tests and local preflight only. No database connection or DDL execution occurred.

## 1. Café backend architecture

The Café module is mounted once at `/api/cafe` from the modular backend. Its current route module is `backend/src/modules/cafe/routes/cafeRoutes.js`; controllers, services, validators and repositories are in the matching subdirectories under `backend/src/modules/cafe/`. Database access uses the shared pool at `backend/src/shared/db/db.js`.

Public menu/category reads remain public. Admin catalogue, order and report routes use the shared Admin guard. Customer order routes use shared Customer authentication and repository/service ownership checks. Staff order operations are integrated through the existing operational Staff cookie/session and RBAC route; no Café-local login or token system was added. Café code does not implement payment execution, wallet operations, inventory deductions or booking persistence.

## 2. Café database design and code assumptions

The repositories assume UUID IDs and these existing relations:

| Relation | Required by current SQL |
| --- | --- |
| `cafe_categories` | `id`, `name`, `description`, `is_active`, `sort_order`, timestamps used by catalogue code. Category references from historical order items are retained with `ON DELETE RESTRICT` in the proposal. |
| `cafe_items` | `id`, `category_id`, `category`, `name`, `description`, `selling_price`, `image_url`, `is_available`, `deleted_at`, timestamps. Admin inserts omit `id`, so a UUID default is required. Public/order reads omit unavailable, soft-deleted and inactive-category items. |
| `cafe_orders` | `id`, `customer_id`, `staff_id`, `guest_name`, `guest_phone`, `total_amount`, `total_cost`, `order_type`, `status`, `created_at`, `updated_at`; proposal adds `order_number`, `payment_method`, `pickup_at`, `notes`. Customer/Staff IDs are profile IDs resolved from authenticated `users.id`. |
| `order_items` | `id`, `order_id`, `item_id`, `quantity`, `unit_price`, `unit_cost`; proposal adds nullable `item_name` and `category_id` historical snapshots. |
| `customer_profiles`, `staff_profiles` | UUID `id` and UUID `user_id`; lookups must return exactly one profile for an authenticated user. Proposal now verifies/establishes unique `user_id` mappings after rejecting duplicate history. |
| `users` | `id`, `name` for report display. |
| `cafe_order_status_history` | Proposed UUID primary key, order FK with `ON DELETE RESTRICT`, uppercase status check, nullable actor UUID (no actor FK), note and timestamp, plus an `(order_id, created_at, id)` lookup index. |

The API type mapping is `mobile` → `PRE_ORDER`, `walk_in` → `WALK_IN`; statuses map to `PENDING`, `ACCEPTED`, `PREPARING`, `READY`, `COMPLETED`, `REJECTED`, `CANCELLED`. The migration rejects null/unknown order types and statuses rather than silently rewriting historical values. It also refuses duplicate profile mappings and duplicate/null order numbers.

These are code and supplied schema-reference assumptions. They are **not** a verified description of the currently configured Neon target. The preflight is blocked before database connection, so live columns, keys, defaults, delete actions, indexes, historical values, row counts and privileges remain unverified.

## 3. Files inspected

The review covered the Café order and report route/controller/service/validator/repository modules under `backend/src/modules/cafe/`, the shared database pool, Admin/Customer/Staff auth integrations, related Café API/report/RBAC tests, `backend/migrations/20261215_cafe_order_foundation.sql`, `backend/docs/cafe-orders-foundation.md`, `backend/scripts/cafe-schema-preflight.cjs`, `backend/test/cafeDatabasePreflight.test.cjs`, and `backend/test/cafeSchemaCompatibility.test.js`. Migration registration files under `backend/scripts/` and `backend/database/` were also inspected to distinguish Café schema work from Authentication/Staff workflows.

## 4. Files changed in this task

- `backend/migrations/20261215_cafe_order_foundation.sql` — strengthened definition checks, profile uniqueness and order-type compatibility guards, safe historical item-name fallback, and restrictive status-history parent FK. It remains a proposal.
- `backend/src/modules/cafe/repositories/cafeOrderRepository.js` — category activation is locked with each menu item during order creation; missing historical menu rows receive a stable display label.
- `backend/src/modules/cafe/repositories/cafeReportRepository.js` — uses profile-to-user joins, uppercase database statuses/order types and completed-order selling-price snapshots; unmatched historical item rows get a stable label.
- `backend/test/cafeSchemaCompatibility.test.js` — added static regression checks for catalog definition guards, profile mapping/order-type safeguards, fallback snapshots and restrictive history FK.
- `backend/docs/cafe-orders-foundation.md` — updated assumptions and migration review notes to match the proposal and distinguish live unknowns.
- `docs/cafe-module-04-backend-database-completion-report.md` — this report.

Other pre-existing local modifications and untracked files remain preserved and are not part of this task’s Café backend corrections. No file was staged, committed, pushed, restored, deleted or moved; no stash operation was performed.

## 5. Backend defects found and corrected

- New order pricing already reads current database selling prices and uses decimal-safe arithmetic; it stores per-line selling-price snapshots and does not trust client totals.
- Order creation now uses an inner join to the category and `FOR SHARE OF i, c`, so a category deactivation update cannot race the availability check and order insert.
- Historical reads and reports now retain a deterministic `Unavailable item` label if a menu item row is no longer available and no item-name snapshot exists.
- Report order type filtering now maps UI values to persisted uppercase values; status aggregation uses the same persisted uppercase lifecycle. Reports join through `customer_profiles.user_id` to `users`.
- Customer ownership checks, Admin guards, Staff cookie/RBAC enforcement, parameterized values, status transition validation and transaction rollback coverage remain in place.

## 6. Database design defects found and corrected in the proposal

- Name-only checks were insufficient for an existing unique key, category FK, status-history table or index. The proposal now checks constraint key columns/actions/validation, table column shape and relevant index key order/validity before accepting existing objects.
- Profile lookups relied on exactly one row but did not guarantee unique `user_id` mappings. The proposal now rejects duplicate mappings and verifies or adds a non-partial one-column unique key.
- Persisted order types were previously assumed rather than guarded. The proposal now validates existing values and the single-column check definition for `PRE_ORDER`/`WALK_IN`.
- A parent order deletion must not erase its audit history. The proposed new history FK now uses `ON DELETE RESTRICT` and the existing-table check expects that action.
- Retained order-item rows with missing menu records could otherwise remain without a display snapshot. The proposal preserves populated values, backfills from retained menu rows, and sets `Unavailable item` only where a name remains unknown. Category stays NULL when its historical value cannot be reconstructed.

No actual database evidence was available to prove these guards match the target. The migration deliberately fails on incompatible historical values or definitions. It does not normalize unknown statuses/types, fabricate category IDs, or alter Module 05 cost values.

## 7. Migration corrections and affected objects

The proposal, if later approved and registered, affects:

1. `cafe_items.id` default (`gen_random_uuid()`).
2. `customer_profiles.user_id` and `staff_profiles.user_id` uniqueness when no exact valid unique key already exists.
3. `cafe_orders.order_number` identity and uniqueness; nullable `payment_method`, `pickup_at`, `notes`; and the persisted order-type/status checks.
4. `order_items.id` default; nullable `item_name` and `category_id`; historical snapshot backfill; and category snapshot FK with `ON DELETE RESTRICT`.
5. Creation/verification of `cafe_order_status_history` and its order/time index.
6. Comments clarifying that cost fields/defaults are not approved cost calculations and `total_amount`/`unit_price` are selling values.

The script is wrapped in a transaction with a 3-second lock timeout and 60-second statement timeout. Identity/unique/check/FK creation can scan data or acquire strong locks. The unbatched snapshot backfill can write-lock many `order_items` rows. The timeout is not evidence of low impact. Table size and contention must be reviewed from a successful preflight before proposing an execution window.

There is no post-commit destructive rollback script. On failure before commit, PostgreSQL transaction rollback is expected. After commit, the safe recovery default is a reviewed forward-fix; any rollback must preserve orders, snapshots and audit history. Do not drop newly added columns or history as an automatic recovery.

## 8. Historical-data compatibility findings

No historical rows were read. The preflight must provide aggregate-only counts for null/duplicate order numbers, distinct status/order-type values, duplicate/missing profile mappings, retained/missing order-item references, snapshot null/orphan counts, category references, and relevant relation/index sizes. The migration will stop on incompatible order values, duplicate profile mappings, duplicate order numbers, or incompatible named definitions. Existing lowercase statuses/order types are not rewritten. Rows with deleted menu items cannot yield a true category/name from the current menu; the proposal uses `Unavailable item` for name only and keeps category unknown.

Existing `cafe_orders.total_cost` and `order_items.unit_cost` defaults remain Module 05-owned. Module 04 does not derive them from sales. Reports use saved `unit_price * quantity` and count sales only for completed orders; they do not calculate costs, profit or margin.

## 9. API contracts

The established contracts are summarized in `backend/docs/cafe-orders-foundation.md`. Core operations are public menu/category reads; Admin category/menu CRUD and order/report reads; Customer create/list/detail with ownership checks; and Staff queue/history/detail, walk-in creation and validated status transitions. Order creation takes item UUIDs/quantities and optional pickup/note/payment-method context; backend reloads prices and availability and returns the persisted pending Customer or accepted Staff order. No API performs payment, wallet, refund, booking association or inventory work.

## 10. Tests and exact results

Executed the focused backend Café/Staff suite with a process-scoped local fixture URL so the pool module could initialize. Test repositories mock query/connect behavior; the database was not contacted. The saved process `DATABASE_URL` value was restored in a `finally` block.

Command (from `backend/`):

```powershell
$savedDatabaseUrl = [Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process')
try {
  $env:DATABASE_URL = 'postgresql://fitpod_test:synthetic-fixture-password@127.0.0.1:5432/fitpod_test'
  node --test test/cafeApi.test.js test/cafeOrdersApi.test.js test/cafeReportsApi.test.js test/operationalCafeOrders.test.cjs test/cafeStaffRbacMigration.test.cjs test/cafeDatabasePreflight.test.cjs test/cafeSchemaCompatibility.test.js
  $testExit = $LASTEXITCODE
  exit $testExit
} finally {
  if ($null -eq $savedDatabaseUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
  else { $env:DATABASE_URL = $savedDatabaseUrl }
}
```

Result: **48 passed, 0 failed, 0 skipped, 0 cancelled**. `node --check` passed for the changed Café order/report repositories, schema compatibility test and preflight helper. `git diff --check` passed; Git printed only line-ending normalization warnings for three pre-existing modified files. These are mocked/static tests, not database integration tests. No PostgreSQL SQL parser/server was run against the migration.

## 11. Preflight results

Ran from `backend/`:

```text
node --env-file-if-exists=.env scripts/cafe-schema-preflight.cjs
Café read-only preflight stopped safely. {"code":"TARGET_METADATA_MISSING","missingVariables":["TEST_DATABASE_URL","TEST_DATABASE_NEON_BRANCH_ID"]}
```

The helper refused to open a connection because the dedicated non-production target and branch identity are missing. It did not query the configured primary target. The configured primary was previously identified as production and must not be used for this work. No customer data, credentials or connection strings were displayed.

## 12. Runtime verification

Backend runtime/API and database-backed browser/mobile flows were not started or live-tested in this task. A verified non-production target is absent. No Booking scheduler, backend startup check, database connection or migration was run. Existing unit/API mocks passed as listed above.

## 13. Remaining configuration requirements

Configure through the approved local secret channel, without sharing values in chat:

- `TEST_DATABASE_URL` for the intended non-production test branch, using `sslmode=verify-full` and a valid direct Neon endpoint whose certificate hostname matches.
- `TEST_DATABASE_NEON_BRANCH_ID` matching that target.
- `DATABASE_URL` and `DATABASE_NEON_BRANCH_ID` as an independently configured primary comparison identity; the known production primary must never be selected as the preflight target.
- Optional independent target pins `FITPOD_ANDROID_DEV_DB_HOST` and `FITPOD_ANDROID_DEV_DB_NAME` should match the approved development endpoint/database when configured.

The database owner must provide the target identity and rotated credential locally, confirm it is non-production, and authorize read-only inspection. The preflight must positively verify TLS authorization, database, role, branch and endpoint before schema queries.

## 14. DDL execution status

**No DDL was executed or registered.** `20261215_cafe_order_foundation.sql` remains an unregistered proposal in `backend/migrations/`; application startup does not apply it and no general Café migration runner was found. The Auth and Shared Staff migration workflows are module-specific and must not be reused for Café schema work.

Before execution, provide the successful aggregate preflight, inspect all definitions and data compatibility, review runtime versus migration-role privileges, estimate locks from relation sizes, prepare backup/recovery and a controlled migration mechanism, then present the exact target and exact SQL object changes for explicit execution confirmation. Registration and execution must be separate decisions. Normal application startup must never apply this migration.

## 15. Git preservation status and next steps

At the start/end of this work, branch remained `Prabhashi`; no staged changes or unresolved merge paths were reported. All existing modified/untracked work was preserved. No stash was applied, dropped or modified. No commit or push occurred. The current working tree contains both this report and earlier local HTTPS/mobile/Café work; the full `git status --short --branch` should be reviewed before any later stage.

Next steps:

1. Database owner configures the approved test target and rotated credential locally and confirms the branch/endpoint identity.
2. Rerun the guarded read-only preflight; stop if identity checks fail and review the aggregate report without customer-identifying records.
3. Reconcile the proposed schema with actual constraints, existing data, privilege results and migration status. Review object locking and an execution window.
4. Establish a Café-owned checksum-pinned migration process and recovery plan, separate from Auth/Staff runners and normal startup.
5. Present the exact non-production DDL plan for explicit approval. Only then apply; afterward verify schema objects, checksums and backend reads/writes through approved tests.
6. Agree the Payment confirmation/cancellation handoff and any Booking association separately. Keep Module 05 cost/inventory out until its owner supplies an approved contract.

## Status labels

- **COMPLETED AND VERIFIED** — Café application code/static checks and 48 focused mocked/static tests listed above; no database connection was made.
- **IMPLEMENTED BUT NOT LIVE-VERIFIED** — revised migration proposal, profile/order-type guards, historical fallback, repository category lock and report query corrections.
- **BLOCKED BY DATABASE CONFIGURATION** — read-only preflight, live schema/privilege/size review, and any database-backed application verification.
- **REQUIRES EXPLICIT DDL EXECUTION CONFIRMATION** — all migration registration/application and post-apply verification that writes/changes the database.
- **BLOCKED BY EXTERNAL CONTRACT** — payment sequencing/verification/cancellation and any Booking association; cost/inventory contracts remain Module 05-owned.
