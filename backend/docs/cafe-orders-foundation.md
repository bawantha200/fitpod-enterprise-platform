# Cafe order backend foundation

This document describes the Café order API and the current migration proposal.
The SQL in `migrations/20261215_cafe_order_foundation.sql` is for review only;
it has not been run and is not registered in the main database migration
workflow. It must not be treated as deployable until its path/registration and
preflight are approved.

## API

Successful responses use `{ "success": true, "data": ... }`. Errors use the
existing application error middleware.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /api/cafe/orders` | shared Customer bearer auth | Create an order from `items: [{ menuItemId, quantity }]`, optional `pickupAt`, `note`, and `paymentMethod`. The API reloads selling prices and availability from the menu tables. |
| `GET /api/cafe/orders/my` | shared Customer bearer auth | List only the authenticated customer's orders. |
| `GET /api/cafe/orders/:orderId` | shared Customer bearer auth | Read an order only when it belongs to the authenticated customer. |
| `GET /api/cafe/staff/orders?bucket=incoming\|history` | shared Café Staff auth | Read active or finished orders; optional status and pagination filters are supported. |
| `GET /api/cafe/staff/orders/:orderId` | shared Café Staff auth | Read order details. |
| `POST /api/cafe/staff/orders/walk-in` | shared Café Staff auth | Create a walk-in order from `customerName`, optional `customerPhone`/`notes`, and menu item IDs/quantities. The authenticated Staff ID is recorded. |
| `PATCH /api/cafe/staff/orders/:orderId/status` | shared Café Staff auth | Change status using a server-validated transition; optional `note` records rejection/status context. |
| `GET /api/cafe/admin/orders` | shared Admin auth | Read orders, with optional status, order type, date range and pagination filters for management/reporting. |
| `GET /api/cafe/admin/orders/:orderId` | shared Admin auth | Read order details. |
| `GET /api/cafe/admin/reports` | shared Admin auth | Aggregate report data for a bounded date range, period/granularity, IANA time zone, optional category UUID, and optional `mobile`/`walk_in` source. Returns summary counts, completed-order sales, average completed order value, trend, category/item/source/hour breakdowns, and order rows. |

Report period requests use `from`, `to` (ISO 8601 instants with an exclusive end),
`periodType`, `periodLabel`, `granularity`, and `timeZone`. The server accepts 1–366
local calendar days and validates granularity against the selected period. Sales,
category/item sales, and average order value are derived from saved order-item
selling-price snapshots for completed orders only. Pending sales include active
orders for continuity with the current report definition. The report does not read
`unit_cost` or `total_cost`, and it does not calculate profit or margins.

The API reuses `requireCustomerAuth`, `requireCafeStaffAuth`, and
`requireAdminAuth`. Menu/category public and Admin routes keep their existing
access behavior.

## Pricing and lifecycle

Order prices are loaded from `cafe_items.selling_price` while the item rows are
locked for the transaction. Unavailable and soft-deleted items are rejected.
The service calculates the total with exact decimal arithmetic using the
database's selling-price precision and stores each unit selling-price snapshot
in `order_items.unit_price`. The API keeps lowercase order type/status values
and the repository maps them to Neon’s uppercase values (`PRE_ORDER`/`WALK_IN`
and uppercase lifecycle states). Customer and Staff auth provide `users.id`;
the repository resolves it to the existing `customer_profiles.id` or
`staff_profiles.id` before writing or filtering order rows. Customer orders
start `pending`; Staff walk-ins start `accepted`. Status changes and notes are
stored in `cafe_order_status_history` in the same transaction as the update.

`unit_cost` and `total_cost` are not derived from selling price or guessed from
inventory. The current Neon schema requires both fields and defaults them to
zero. Café inserts omit them so those existing defaults apply. Zero is only the
database placeholder/default; it is not an approved cost value. Module 05 must
define the cost contract before cost, profit, or margin reports are presented
as authoritative.

## Payment handoff still needs agreement

Customer order creation returns the order ID, display order number, selling
total, selected payment-method context, and current order status. It does not
call a payment endpoint, read a wallet, mark an order paid, create a payment
record, or issue a refund. The order is initially `pending` while the Payment
module contract is unresolved.

Before connecting the Customer Confirm Order UI, agree with the Payment owner
on: whether order creation precedes or follows payment authorization; how the
order reference and amount are handed off; retry/idempotency behavior; how a
verified payment result is returned and authenticated; how payment failure or
abandonment affects the order; and which module owns cancellation/refund status
coordination. No callback or sequencing contract is assumed here.

## Customer cancellation and booking association

Customer cancellation is not exposed by the order API. The order flow carries a
payment-method selection as context only, and there is no agreed payment state,
refund action, or coordination contract. A Customer cancellation endpoint must
wait for the Payment owner to define how unpaid, pending-payment, and confirmed
payments affect order status and whether or when a refund is required. Existing
Staff lifecycle transitions are not a substitute for that Customer contract.

The order API accepts a pickup timestamp, not a booking ID. The reviewed
`cafe_orders` schema information and current order DTO do not establish a
booking foreign key or validation API. Checkout may use the start time of an
upcoming booking as a pickup-time choice, but the Café order does not persist or
claim a booking association. Add that capability only after the database owner
and Booking owner agree on the target table/key, referential rules, access
checks, and order API contract.

## Migration review points

The revised proposal adds order number, payment context, pickup time, notes,
item/category snapshots, and status history to the existing tables. It keeps
the existing profile foreign keys and cost defaults, and backfills snapshots
only from retained menu rows. The proposal remains unexecuted and unregistered:
the inspected project has explicit Auth and Staff migration workflows but no
general Café migration registration. A database owner must approve a migration
path/registration process and inspect existing order-table indexes before this
proposal is considered ready to run.

## Database assumptions to verify before migration review

The API and report SQL assume these public relations and fields. This is a
code-derived checklist, not evidence that the current Neon branch matches it.

| Relation | Application assumptions |
| --- | --- |
| `cafe_categories` | UUID `id`; `name`, `is_active`, `sort_order`; category deletion must be restricted while an order-item snapshot references the category. |
| `cafe_items` | UUID `id`, `category_id`, `name`, `selling_price`, `is_available`, `deleted_at`; public reads and order creation exclude unavailable, deleted, or inactive-category items. Admin creation omits `id`, so a UUID default is required. |
| `cafe_orders` | UUID `id`; `customer_id` and `staff_id` refer to profile IDs; `guest_name`, `guest_phone`, `total_amount`, `order_type`, `status`, `created_at`, and `updated_at`; the proposal adds `order_number`, `payment_method`, `pickup_at`, and `notes`. Customer and Staff order rows use `customer_profiles.id` / `staff_profiles.id`, resolved from authenticated `users.id`. |
| `order_items` | UUID `id`; `order_id`, `item_id`, `quantity`, `unit_price`; the proposal adds nullable `item_name` and `category_id` snapshots. Existing order and item foreign keys are expected to remain valid. |
| `customer_profiles`, `staff_profiles`, `users` | Both profile tables have `id` and `user_id`; the Customer and Staff identity joins rely on those keys. Report display also reads `users.id` and `users.name`. |
| `cafe_order_status_history` | New table: UUID primary key, order reference with `ON DELETE RESTRICT` to preserve audit rows, uppercase status check, nullable UUID `changed_by` without an actor FK, note and timestamp. The order/time index is added by the proposal. |

The expected key relationships to verify are: each table's UUID `id` primary
key; `cafe_items.category_id` to `cafe_categories.id`; order customer/staff
profile IDs to their profile tables; `order_items.order_id` to
`cafe_orders.id` and `order_items.item_id` to `cafe_items.id`; and the new
history order FK. The order-item order FK is expected to cascade on order
deletion; the proposed category snapshot FK restricts category deletion. The
new status-history FK restricts order deletion so status audit rows remain.
Verify the actual `conkey`/`confkey`, uniqueness and delete action. The lookup
from user IDs to profile IDs must return exactly one row, so verify uniqueness
on both profile `user_id` columns rather than assuming it.

The repository maps API order types to `PRE_ORDER` and `WALK_IN`; it maps
statuses to uppercase `PENDING`, `ACCEPTED`, `PREPARING`, `READY`, `COMPLETED`,
`REJECTED`, and `CANCELLED`. The proposed status constraint permits those
values. A read-only preflight must report existing distinct values and counts
before the constraint change. Existing lowercase or legacy values are not
normalized by the proposal and could make constraint validation fail or be
ignored by the uppercase report filters.

The order repository omits `cafe_orders.total_cost` and `order_items.unit_cost`
on insert and therefore assumes their existing defaults supply zero. Those are
Module 05-owned cost fields; Module 04 must not derive them from selling price.
The migration comments also assume `total_cost`, `unit_cost`, `total_amount`,
and `unit_price` already exist. Verify their types, nullability and defaults.
Report SQL uses only `unit_price * quantity` from completed orders, never the
cost fields.

The proposal adds or verifies unique profile `user_id` mappings, a unique
constraint for `cafe_orders.order_number`, a check for supported persisted order
types, a category FK from order-item snapshots with `ON DELETE RESTRICT`, and
the status-history order/time index. Existing PKs, profile FKs and order/item FKs
must be inventoried by column mapping and delete action, not only by constraint
name. Inspect all indexes and defaults used by the order list, owner filters,
report date range and joins. The proposal does not add performance indexes for
those existing-table queries because their current index definitions were not
established here.

The runtime role needs only the reviewed application operations: `SELECT` on
categories, items, orders, order items, status history, profiles and the user
columns used for joins; `INSERT` on orders, order items and history; `UPDATE` on
order status/history-related fields and category/item management fields; and
category `DELETE` for the existing guarded category-removal operation. Item
removal is a soft-delete update. Reporting is read-only. It must not write
costs, payment records, Wallet data or inventory. The migration role is
separate and needs reviewed `ALTER`, `CREATE`, constraint/index and backfill
privileges on the exact objects. Do not grant schema-owner access to the
application role. Confirm actual grants and effective privileges rather than
inferring them from role names.

## Read-only database preflight plan

Run this only after the database owner authorizes the exact non-production Neon
branch and supplies a rotated credential through the approved local secret
channel. Do not include a connection URL or bind values in the report. Use the
same approved endpoint and role intended for the later application test, with
full certificate and hostname verification. Before schema inspection, verify
TLS authorization and compare `current_database()`, `current_user`, the Neon
branch setting, server address and replica state with owner-supplied target
metadata. Stop on any mismatch.

The read-only helper is `backend/scripts/cafe-schema-preflight.cjs`. It requires
`TEST_DATABASE_URL`, `TEST_DATABASE_NEON_BRANCH_ID`, `DATABASE_URL`, and
`DATABASE_NEON_BRANCH_ID`; it uses the test URL and branch for the preflight,
and uses the primary URL/branch only to prove that the inspection target is
separate. When the independently configured `FITPOD_ANDROID_DEV_DB_HOST` and
`FITPOD_ANDROID_DEV_DB_NAME` values are present, it also cross-checks those. It
rejects the known production endpoint and branch before connecting, then
matches the connected database, endpoint and branch to the configured target
before schema queries. Run it from `backend/` with
`node --env-file-if-exists=.env scripts/cafe-schema-preflight.cjs`. It emits
only the verified target identity and schema/aggregate report and saves a
timestamped JSON report under `backend/docs/`. If either required identity
variable is missing or any configured target pin mismatches, it stops before
opening a database connection. No
connection string, username/password tuple, customer identity or row-level
order data is printed.

Perform the inspection in one short `REPEATABLE READ READ ONLY` transaction
with statement and lock timeouts. It must contain only catalog `SELECT`s and
aggregate/data-validation `SELECT`s. Do not run `EXPLAIN ANALYZE`, DDL, DML,
locks, migration scripts or startup workers. Return metadata and aggregate
counts only; do not export customer names, phone numbers, order notes or other
row contents.

Collect:

1. For every relation in the table above, report existence, relation kind,
   columns, PostgreSQL types, nullability, defaults, generated/identity
   attributes, primary keys, unique/check/foreign-key definitions, validation
   state and delete actions.
2. Report indexes on `cafe_orders`, `order_items`, menu/category tables and
   profile/user joins, including validity, uniqueness and indexed columns.
3. Report aggregate counts for null/duplicate order numbers, distinct
   `order_type` and `status` values, missing or mismatched profile links,
   order-item references with no retained item, category snapshot candidates,
   and snapshots already populated. Report cost defaults and aggregate NULL
   counts, not financial row data.
4. Check whether `gen_random_uuid()` is available and inspect effective
   privileges for the approved runtime and migration principals. Check required
   table/sequence/schema rights without attempting a write.
5. Capture approximate relation sizes and relevant index validity to assess the
   identity addition, uniqueness validation, FK/check validation and full
   order-item snapshot backfill. Use an owner-approved maintenance window and
   a representative contention rehearsal before estimating impact.

The current static compatibility test checks selected SQL text patterns only;
it cannot establish any of these live facts. The current proposal also has no
explicit rollback file. Its transaction protects against a failed pre-commit
run, but it does not supply a post-commit rollback or recovery procedure.

## Migration registration and safety review

The file under `backend/migrations/` is not picked up by `npm run dev`, the
application startup, or a generic migration script; no generic Cafe migration
runner was found. The Auth script accepts its own fixed database migrations,
and the Shared Staff manifest and runner accept only their checksum-pinned
operations and enforce Staff-specific target/approval rules. Do not register a
Cafe schema migration in either workflow.

After schema review and explicit database-owner approval, the proposed path is
to place the reviewed, immutable SQL under `backend/database/migrations/`, add
a Cafe-owned SHA-256 manifest and a dedicated guarded runner under
`backend/scripts/`, and document a read-only preflight followed by a separately
approved apply operation. The runner must validate target identity, direct
endpoint/branch, TLS, reviewed checksum, migration principal, recovery
reference and advisory lock; it must stop with redacted errors. Registration
and execution are separate approvals. Normal application startup must never
apply this migration.

The proposal is transaction-wrapped with a 3-second lock timeout and 60-second
statement timeout. It backfills NULL snapshots from retained menu rows, keeps
populated snapshots, and assigns `Unavailable item` when an old item row cannot
be found; its category remains NULL when it cannot be reconstructed. Adding
identity/unique/check/FK objects can validate or scan existing rows and acquire
strong table locks; the unbatched `order_items` update can write-lock many rows.
The timeout bounds a run but does not make it low-impact.

The proposal now checks catalog definitions before reusing its order-number
constraint, profile uniqueness, category snapshot FK, status-history table and
history index. It verifies persisted order source/status values against the API
contract and stops on incompatible historical values rather than rewriting
them. `CREATE TABLE IF NOT EXISTS` is followed by a shape/key/check review. The
static test exercises these safeguards as text but cannot prove their behavior
against PostgreSQL or the target schema. Existing base-column types/defaults,
FK actions, duplicate profile links, historical values and table size remain
live-preflight items; do not infer safety from `IF NOT EXISTS` alone.

Because applying the migration creates historical status rows/columns and may
backfill order data, do not make a generic destructive rollback the default.
Agree on backup/recovery, forward-fix behavior, and any rollback that preserves
those records before the separate apply approval.

## Backend startup checks and background work

There is no Café database migration or Café write job in backend startup. The
startup checks are owned by Booking and Payment integration:

| Startup work | Owner | Database effect |
| --- | --- | --- |
| `prepareGroupBookingRuntime` / `inspectGroupBookingSchema` | Booking | Always performs a catalog `SELECT` to check required Group Booking tables, columns, indexes, unique keys and constraints. If Group Booking settlement is enabled, it also connects and reads the Neon branch identity. No schema change occurs. |
| `preparePaidBookingCancellationRuntime` | Booking/Payment | Unless `PAID_BOOKING_CANCELLATION_ENABLED=false`, connects and reads the refund and Wallet constraint/column metadata. If explicitly enabled, incomplete schema blocks startup. No schema change occurs. |
| Minute reconciliation (`recoverGroupDeadlines`, expired hold release, ended-booking completion) | Booking | Starts after the HTTP listener unless the local job pause is explicitly enabled. These operations can update Booking, participant and Group workflow rows. |
| Group settlement dispatcher | Booking with Payment/Wallet dependencies | Starts only when Group Booking settlement and schema gates provide an executor. It can perform booking/payment/wallet workflow writes. |

`FITPOD_LOCAL_PAUSE_JOBS` only affects post-listen jobs; it does not suppress
the pre-listen schema checks. Do not set a pause or feature flag to make a
database-backed Café test appear healthy. The Booking owner must approve the
normal local job behavior against the selected non-production target. If that
target is not suitable for lifecycle writes, do not start the ordinary backend
until an owner-approved local runtime policy is agreed. Cafe-only backend
startup is not available because the server mounts the modular application and
runs these shared startup checks before listening.

## Required approvals

Before read-only preflight, obtain from the database owner: explicit permission
to connect; the exact non-production Neon branch ID, database name and endpoint
to verify; confirmation of the allowed inspection role; a newly rotated
credential delivered through the local secret channel; the expected TLS and
direct/pooler policy; and permission to return redacted catalog/aggregate
results. Do not send credentials in chat or include them in this report.

Before migration registration or execution, separately obtain approval for
the verified schema assumptions, migration role and grants, checksummed file,
maintenance window, representative lock/backfill plan, recovery checkpoint,
and explicit apply operation. The preflight approval does not authorize DDL.
Confirm with the Authentication owner whether an actor-ID FK may be added to
status history; the proposal intentionally leaves `changed_by` without one.
Confirm with the Booking owner whether any future booking association is
supported; this schema/API currently stores only a pickup timestamp.
