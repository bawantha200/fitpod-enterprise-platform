# Shared Neon Café order permissions

**Applied to shared development on 2026-12-21 UTC.** The fourth active Staff history record is `staff_cafe_order_rbac`, SHA-256 `923eeffd446c8f75ad506849bfee287e1dc325cb67feb40289135f3095b3f7d3`. It registered Café Accept and Reject and added both grants to Café Operator. The qualified result was 26 permissions and 26 grants, including 11 Café and 15 Inventory grants.

The pre-RBAC recovery branch is `br-shy-sea-ao5shepa`. It predates the [M04 foundation](cafe-order-foundation-integration.md). Restoring it would also discard later changes. Publication requires no migration replay.

The procedure below covers the fourth migration only and requires separate approval for any new target. The runner treats the shared development database as a production target. Never run the SQL file directly or during application startup.

## Release decision

The project manager approved manual acceptance and rejection of pending orders. These actions remain independent grants. The migration assigns both to every current and future Caf? Operator by default. Run the [release checklist](staff-permission-registration.md) on the exact reviewed build. Record the affected profile count for approval. This business decision does not authorize shared database changes.

The corrected application supports the three verified core migrations with the order extension absent or cleanly rolled back. In this state Staff authentication, management and non-order operations remain available. Operational Staff order endpoints return 503. The previous merged revision requires all four migrations. Do not restore traffic to that revision on a three-migration database.

## Preflight and backup

1. Record the exact application revision and migration manifest. Run the disposable tests in `tests/sharedStaffMigration.postgres.test.js` with PostgreSQL 18, OpenSSL and both dependency trees installed. Require the catalogue, grant preservation, revocation, recovery and unauthorized access assertions to pass. Verify the approved build on a clean checkout with LF SQL files.
2. Assign an operator and recovery owner. Obtain explicit shared database approval. Schedule downtime, block ingress and drain all applications, workers, scheduled jobs and developer instances using the shared target, including older revisions. Keep them stopped through verification. The activation row alone does not freeze all writers.
3. Use the approved direct, TLS-verified owner connection in a private maintenance session. Verify the identity below and run `database/checks/shared-staff-after.sql`. Save the activation row, migration hashes, grant counts and Admin parity results in restricted change evidence. Confirm zero missing anchors. Compare the first three active checksums to `database/checks/shared-staff-migration-manifest.json`. Stop on drift, any fourth history row including a rolled-back row, unexpected assignments, or concurrent activity.

```sql
BEGIN READ ONLY;
SELECT current_database() = 'fitpod_db' AND current_user = 'neondb_owner'
  AND current_setting('neon.branch_id',true) = 'br-green-sunset-ao1gag58'
  AND NOT pg_is_in_recovery() AS target_ok;
SELECT * FROM public.fitpod_staff_activation;
SELECT count(*) AS eligible FROM public.roles
 WHERE code='CAFE_OPERATOR' AND is_active AND NOT is_system;
SELECT count(*) AS affected_profiles FROM public.staff_roles sr
 JOIN public.roles r ON r.id=sr.role_id WHERE r.code='CAFE_OPERATOR';
SELECT count(*) AS existing_codes FROM public.permissions
 WHERE code IN ('cafe.orders.accept','cafe.orders.reject');
SELECT count(*) AS history_rows FROM public.fitpod_staff_schema_history
 WHERE migration_id='staff_cafe_order_rbac';
ROLLBACK;
```

Require target_ok true, exactly one singleton with all four flags true for this plan, eligible 1, approved affected profile count, existing_codes 0 and history_rows 0.

4. While drained, create a restricted Neon recovery branch from the verified shared branch at the pre-change point. Record its branch ID, source ID, UTC time and retention. Verify independent read access to the recovery copy and compare its three checksums, activation flags, role grants and Admin parity to the source. Confirm a usable restore path and sufficient retention with the recovery owner. Stop if backup or recovery cannot be verified. Never point ordinary clients at the backup.

## Maintenance and execution

Use one verified direct owner session with stop-on-error for the activation transactions. Recheck the target before each transaction. Require exactly one returned row before committing. On any discrepancy roll back and stop. The freeze must commit before the separate runner connects.

```sql
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='25s';
SELECT pg_advisory_xact_lock(46190,0);
UPDATE public.fitpod_staff_activation
   SET staff_api=false, expanded_authorization=false, management_reads=false, expanded_writers=false
 WHERE singleton AND staff_api AND expanded_authorization AND management_reads AND expanded_writers
   AND current_database()='fitpod_db' AND current_user='neondb_owner'
   AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
 RETURNING *;
-- Commit only after verifying one all-false row.
COMMIT;
```

Verify the committed all-false row from a second connection. The approved operator supplies the following existing runner inputs only to the maintenance process, outside application environment files and shell history.

- `FITPOD_SHARED_MIGRATION_DATABASE_URL` uses the independently verified direct owner endpoint. The runner checks the host fingerprint and rejects pooled endpoints.
- `FITPOD_SHARED_RECOVERY_REFERENCE` identifies the verified recovery evidence, 8–120 characters from letters, digits, colon, underscore and hyphen.
- `FITPOD_SHARED_WRITERS_FROZEN=true` only after drain and freeze verification.
- `FITPOD_SHARED_MIGRATION_APPROVAL=fitpod_db:production:staff-migration` only after explicit authorization.

From `backend`, run once after authorization.

```sh
node scripts/shared-staff-migration.cjs cafeOrders 923eeffd446c8f75ad506849bfee287e1dc325cb67feb40289135f3095b3f7d3 --execute-approved-production
```

The runner hashes raw bytes, checks target identity and runs transactional SQL. Never change the checksum to accommodate line endings. On timeout or error inspect committed state from a new connection before deciding on recovery.

## Verify and restore activation

With traffic still drained, rerun the read-only checks and `database/checks/shared-staff-after.sql`. Require four exact active manifest hashes, unchanged Admin parity, unchanged unrelated grants, all flags false and exactly these two new grants on CAFE_OPERATOR alone.

```sql
SELECT p.code,p.module,p.is_active,p.is_operationally_assignable,p.deactivated_at,r.code AS role
FROM public.permissions p LEFT JOIN public.role_permissions rp ON rp.permission_id=p.id
LEFT JOIN public.roles r ON r.id=rp.role_id
WHERE p.code IN ('cafe.orders.accept','cafe.orders.reject') ORDER BY p.code;
```

Require two rows, module cafe, both flags true and no deactivation. For the observed baseline expect 26 permissions and 11 Café Operator grants. Restore only the recorded flags. This transaction applies exclusively to the verified all-true baseline.

```sql
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='25s';
SELECT pg_advisory_xact_lock(46190,0);
UPDATE public.fitpod_staff_activation
   SET staff_api=true, expanded_authorization=true, management_reads=true, expanded_writers=true
 WHERE singleton AND NOT (staff_api OR expanded_authorization OR management_reads OR expanded_writers)
   AND current_database()='fitpod_db' AND current_user='neondb_owner'
   AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
 RETURNING *;
-- Commit only after verifying one row matching the saved baseline.
COMMIT;
```

Start one approved backend and HTTPS frontend with other writers blocked. Verify Admin login, Staff list, roles, permission catalogue and role details, Staff login, session restoration, authorized Café reads and logout. Confirm denied requests remain denied. Use approved test accounts only. Check the two permissions are assignable and retained in the editor without submitting changes. Keep order mutations and role-edit rehearsals on disposable data. Reopen ingress and resume workers only after checks pass. Retain recovery evidence and remove temporary maintenance access.

## Recovery decision

- If no fourth row or new permissions committed, verify the complete three-migration baseline. Restore the saved activation flags with the transaction above only if frozen. Use the qualified core-compatible build or keep traffic closed. Verify Staff management is available and Staff orders fail closed.
- If the migration committed and no business changes occurred, freeze again if necessary. With separate rollback approval and the same runner controls, verify the forward hash, active permission metadata, two original grants and no other recipients. Run the following only if the preconditions hold.

```sh
node scripts/shared-staff-migration.cjs cafeOrdersRollback 9041f0f82c7c3b2ddf6dbb86f37753ed5ab4612ba3ed3205eb2782109dad2705 --execute-approved-production
```

- Verify the fourth history row has a rollback timestamp and matching rollback hash, both permissions are absent, and all prior checks and grants match baseline. Restore the recorded flags with a compatible application revision while drained. The forward script rejects replay after rollback. Never erase history to force a retry.
- For an ambiguous commit, drift, post-cutover writes, failed rollback or guard rejection, leave access closed. Preserve current evidence. Reconcile against the recovery branch on an isolated copy and obtain a separately reviewed forward repair or restore plan accounting for any subsequent data. Do not overwrite the shared database or redirect the application to an unapproved branch.
