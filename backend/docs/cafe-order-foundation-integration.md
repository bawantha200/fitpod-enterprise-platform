# M04 Café order foundation

**Applied to shared development on 2026-12-21 UTC.** The pre-foundation recovery branch `br-nameless-violet-aolqotsa` includes the [fourth Staff migration](staff-cafe-order-migration-plan.md). Preserve both recovery branches. Publication requires no migration replay.

The original `20261215_cafe_order_foundation.sql` is a proposal. Do not apply it to the shared database or on application startup. The reviewed migration is [20261222_cafe_order_foundation_shared.sql](../migrations/20261222_cafe_order_foundation_shared.sql). Its [retained-session runner](../scripts/cafe-foundation-migration.cjs) checks the raw LF bytes against SHA-256 `d859fb219f2ed5a7fed9816e1d9896d87ae27ba7bab4f39cfa11ecd4821c10c5`. PostgreSQL records the checksum, application time and recovery reference in `public.fitpod_cafe_schema_history`. Existing Staff migration history is independent.

## Compatibility decisions

* Orders retain their UUID primary key, timestamps, profile foreign keys and existing type values `PRE_ORDER` and `WALK_IN`. API sources are `mobile` and `walk_in`. Customer identity for reports follows the customer profile to users. History actors reference user IDs.
* The proposal's lowercase checks conflict with the repository. The original named status constraint omitted `ACCEPTED` and `REJECTED`. Both the replacement and the new history table accept the same seven uppercase states. Customers start pending and staff-created walk-ins start accepted. Only an explicit authorized action decides a pending order.
* Existing lines retain quantity and selling-price snapshots. Any pre-existing orders receive new display numbers in creation-time and UUID order. The unique bigint identity starts above the maximum. Gaps are normal. No historical notes, pickup times, selections, status changes, line names or categories are inferred. Legacy reads can fall back to current menu information. New lines store name and category at creation.
* The phone column supports the validated 30-character walk-in input. Existing UUID, timestamp and nonnegative amount defaults and checks are reused. Existing customer, status and line-order indexes remain. The migration adds indexes for the display number, category snapshot and ordered history. It avoids redundant foreign keys to users and duplicate order-item indexes.
* M03 remains responsible for payment state. The optional wallet/online selection never implies payment. The existing payment type, gateway, status and booking/order references remain unchanged. M05 costs retain all existing values. Future unknown costs are NULL, so the migration also removes the former zero defaults. Reports use selling-price snapshots.
* The staff API uses `/api/staff/cafe/orders` and operational Staff cookies. Admin reports and order reads use `/api/cafe/admin`. The earlier proposal's legacy staff paths do not apply.

## Recovery and verification

The shared operation used database-wide admission isolation with two retained direct owner sessions and independent rescue access through `postgres`. The verified full-data pre-foundation recovery branch is `br-nameless-violet-aolqotsa`, created from `br-green-sunset-ao1gag58` at 2026-12-21 19:24:13 UTC. Its connection restriction was restored on the independently identified child. Keep it separate from the older pre-RBAC recovery point. Neither branch is an application endpoint.

Before commit, roll back the entire transaction on any verification error. For an uncertain commit, keep clients stopped, check the ledger, schema and data using an independent authorized session, and never replay on an ambiguous outcome. If a post-commit problem occurs, retain the snapshot, reproduce on an isolated copy, reconcile any subsequent writes and obtain review for a forward repair or recovery. Do not drop columns containing new orders or restore the older pre-RBAC branch over the shared database.

Read-only verification for the applied migration:

```sql
BEGIN READ ONLY;
SELECT migration_id, sha256, recovery_reference, applied_at
FROM public.fitpod_cafe_schema_history;
SELECT count(*) AS orders, count(DISTINCT order_number) AS distinct_numbers
FROM public.cafe_orders;
SELECT status, count(*) FROM public.cafe_order_status_history GROUP BY status;
ROLLBACK;
```

For repeatable offline regression tests, use a dummy loopback DATABASE_URL for the backend mock suites. Run the five Café test files in `backend/test` covering API, orders, reports, foundation and operational authorization. Run `node --test tests/cafeOrderPermissions.test.js tests/cafeOrdering.test.js tests/staffNavigation.test.js` from `web-app` alongside its Café service and model suites. Use disposable data for actual order decisions or payment-adjacent tests.
