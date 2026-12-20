# Staff RBAC transactional compatibility

The existing staff identity and session repositories continue authorizing against `staff_profiles.role_id`. The new RBAC service is an internal foundation with an injected database executor. The application router, login, and session composition do not import it.

## Compatibility writer

- The existing provisioning service and CLI still accept one legacy role, `ADMIN` or `CAFE_STAFF`. The existing trusted operator workflow remains the only path that can provision an Admin. Neither the RBAC read service nor a general operational API can grant Admin membership.
- `FITPOD_STAFF_ROLE_COMPATIBILITY` is a process setting for the provisioning CLI. Unset or `false` selects the legacy writer on the unexpanded schema. The value `true` requires the expansion. The current writer checks the expansion marker while it holds the legacy role lock and rejects the opposite schema/mode combinations. Keep older binaries and ad hoc writers stopped until compatibility is active.
- Provisioning takes a share lock on the existing role before inspecting the schema and creating the user and profile. Compatibility mode verifies the active role code and captures the new profile UUID with `RETURNING id`. It inserts the corresponding junction row on the same connection before commit. Existing email and employee-code uniqueness, bounded lock and statement waits, and transaction rollback apply to the full operation.
- `assigned_at` records the actual junction insert. The CLI has no authenticated staff actor and writes a null assigner. A trusted internal caller can pass its verified actor's user UUID through the service options. The foreign key enforces existence. This option carries attribution and does not authenticate or authorize the caller.
- Authority and account identities are unchanged. Existing inactive role links are preserved for parity. The writer declines new assignments to inactive roles. Compatibility mode has no role replacement, multiple-role assignment, or grant-editing operation.

## RBAC reads and reconciliation

The repository reads assignments, active roles, catalogue entries, role grants, eligible staff, and parity. Effective operational resolution uses one SQL statement to check the current user's staff type, active account, deletion state, and profile while unioning distinct permission codes across active operational roles. System roles, protected or inactive permissions, inactive roles, and ineligible accounts contribute no operational access. An eligible staff account can have an empty permission set. The resolver is internal and has no token issuance, fallback to legacy grants, Admin bypass, or Customer access rule.

`reconcileLegacyStaffRoles(pool)` is a maintenance service for the compatibility window. Run it only after verifying the target, capturing the parity and reconciliation evidence, and coordinating a writer freeze. It locks roles, then profiles and assignments, then catalogue and grants. It compares the two representations, removes unmatched junction rows with unknown actors, inserts missing legacy assignments with unknown actors, and preserves matching rows with their original timestamps and actors. It verifies assignment and eligible Admin set parity before committing. It refuses attributed conflicts, nonlegacy role codes, or a populated catalogue or grant table. Review such cases manually under the freeze. Its result includes before and after aggregate parity and the inserted and removed counts. The reconciliation operation is not wired to the provisioning CLI or to an HTTP endpoint.

## Protected administrator membership design

Keep the protected `ADMIN` role and protected capabilities outside the operational grant model. A future Admin membership workflow must authenticate and authorize the actor separately, record the actor and reason in an audit record, and serialize all operations that can reduce eligible Admin membership with a common transaction lock. Membership removal, demotion, suspension, soft or hard deletion, and changes to role status must participate. Within the same transaction, recheck eligibility and require at least one active, nondeleted Staff Admin after the proposed write. Only then should the transaction commit the change, audit record, and any required session revocations. Existing Admin sessions must continue checking current eligibility. This invariant must be qualified under concurrent attempts before that workflow is enabled. This phase adds no membership mutation workflow.

## Normal Neon procedure pending approval

1. Confirm the approved target host and database through the existing target verification procedure. Record the change owner, maintenance window, application version, exact migration SQL revision, and recovery point. Verify the usable backup or recovery point and rehearse restoration on an independently approved isolated target. Confirm that a recovery operator and an agreed restoration time are available.
2. Inventory scripts, deployed binaries, jobs, direct SQL, and external integrations that can assign or delete staff accounts or profiles. Pause them and drain in-flight writes. Record the legacy schema, row counts, and eligible Admin count. Confirm the legacy and session constraints and verify the approved migration has not already run.
3. Apply only the approved Phase 02 forward SQL as its own transaction through a fail-on-error runner on the verified target. On failure, keep writes paused and inspect the database catalog before retrying. After an uncertain connection or commit outcome, verify the actual schema and parity before issuing any more DDL.
4. Run the checked-in read-only parity query. Require zero missing and extra assignments and zero missing and extra eligible Admin identities, with equal legacy and junction counts. Verify the catalogue and grants are empty. Review anomalies before continuing. Run the maintenance reconciler only while legacy authority and the reconciliation boundary still apply.
5. Switch every approved provisioning invocation to the Phase 03 code with compatibility explicitly enabled. Verify the provisioning database principal can read the role metadata and insert assignments. Verify the reconciliation principal separately. Under separate operational approval, verify the configured target and both write results. Recheck exact parity and legacy Admin eligibility before releasing the writer freeze. Monitor parity after resuming writes. Freeze again on any mismatch. Reconcile under the same procedure or escalate attributed conflicts for review.
6. For rollback, freeze and drain writers again. Check the Phase 02 rollback guard and preserve the before state and assignment provenance. In particular, an attributed assignment, populated catalogue, divergent assignment, or altered role metadata can block that rollback. Escalate rather than deleting evidence to make the guard pass. Once the additive schema has been removed and verified, restore the legacy writer configuration before resuming writes. Recovery from later role or grant activation requires a separately approved plan.
7. Before a future read cutover, approve the role defaults and permission catalogue, qualify permission enforcement and the last-active-Admin invariant, verify audit and session revocation behavior, and establish a full rollback procedure that accounts for multiple roles. Verify exact parity under a writer freeze immediately before switching any reader. Retire the reconciler and the compatibility writer only after the legacy rollback window closes and the new writer and readers are authoritative. Relaxing `staff_profiles.role_id` and retiring `CAFE_STAFF` require their own staged changes.

## Controlled production writer release

The operator reported that all 10 manual Admin Portal acceptance checks passed and explicitly released the staff-role writer freeze for authorized compatibility-mode provisioning only.

Every authorized provisioning invocation must use the existing transactional writer with `FITPOD_STAFF_ROLE_COMPATIBILITY=true`. Legacy authorization remains authoritative. Keep legacy-only writers paused and verify exact staff assignment and eligible Admin parity after authorized provisioning. If parity drifts, pause provisioning and investigate under the reconciliation procedure before resuming.

This approval leaves production permissions inactive and does not authorize RBAC cutover, development accounts in production, or database mutations during the Staff Portal audit. Recording it does not run provisioning or change configuration.

## Disposable rehearsal

From `backend`, set `FITPOD_STAFF_SESSION_PG_BIN` to the installed local PostgreSQL binary directory for the test process and run:

```powershell
node --test --test-concurrency=1 tests/staffRbacCompatibility.postgres.test.js tests/staffRbacExpansion.postgres.test.js
```

The fixture creates a new loopback cluster and verifies its data directory, address, and database before installing the UUID-based legacy fixture. Compatibility tests apply the Phase 02 SQL to that cluster. The operational read test introduces temporary synthetic roles and grants inside a rolled-back fixture transaction. The review-only 51-entry catalogue and its proposed defaults remain unchanged.
