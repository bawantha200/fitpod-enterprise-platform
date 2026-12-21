# Staff RBAC schema expansion — Phase 02

Phase 02 records legacy staff memberships in an additive schema. The checked-out authorization code still reads `staff_profiles.role_id`. No operational roles or permissions are activated by this phase.

## Review files

| File | Purpose |
|---|---|
| [Forward migration](../database/migrations/20261216_expand_staff_rbac.sql) | Adds role metadata and three tables, then copies the current assignments in one transaction. |
| [Assignment parity query](../database/checks/staff_rbac_legacy_parity.sql) | Returns aggregate differences between the two assignment and Admin eligibility representations. It is a diagnostic query. |
| [Phase 02 rollback](../database/rollbacks/20261216_expand_staff_rbac.sql) | Removes additive objects in one transaction if the grants are empty and the projection still matches legacy data. |
| [Permission catalogue](../database/catalogues/staff-rbac.proposed.json) | Review-only seed data and proposed role mappings. It contains no executable database seed. |

## Proposed relationships

```mermaid
erDiagram
    USERS ||--o| CUSTOMER_PROFILES : has
    USERS ||--o| STAFF_PROFILES : has
    STAFF_PROFILES ||--o{ STAFF_ROLES : holds
    ROLES ||--o{ STAFF_ROLES : assigned
    USERS o|--o{ STAFF_ROLES : assigns
    ROLES ||--o{ ROLE_PERMISSIONS : holds
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted
    ROLES ||--o{ STAFF_PROFILES : legacy_role
```

### Role metadata

The existing UUID primary key, `name`, `description`, `created_at`, unique name, and two-value name constraint remain. `code varchar(63)` is unique and required, with an uppercase identifier format. The migration initializes each code from its legacy name. `is_system` and `is_active` default to false and true respectively. Existing Admin receives protected system classification. Existing Café Staff remains active. A check keeps the Admin name and code aligned and requires an Admin row to be a system role and active. Future writers must protect the code and Admin membership separately.

`updated_at` defaults to the transaction time on insertion. Future edit APIs must maintain it as part of their writes. `deactivated_at` is null for active rows and required for inactive rows. No triggers or application authorization changes are introduced.

### Assignments and permission grants

- `staff_roles` has a composite primary key on `(staff_profile_id, role_id)`. Deleting a staff profile cascades its assignments. Deleting a referenced role is restricted. `assigned_by` references `users.id` and becomes null if that user is deleted. Its index supports the FK lookup. `assigned_at` defaults to the transaction time. The role-side index supports membership queries.
- `permissions` uses a generated UUID, unique lower-case `domain.resource.action` code, display name, module, description, explicit operational assignability, active status and lifecycle times. The module must equal the code prefix. Assignability defaults to false. The module has a catalogue lookup index.
- `role_permissions` has a composite primary key on `(role_id, permission_id)`. Referenced roles and permissions require explicit grant removal before deletion. A permission-side index supports reverse lookup. Catalogue assignability and Admin grant policy will be enforced by the future role management and authorization layer.

### Compatibility and rollback window

The migration locks roles before freezing writes to staff profiles, matching the legacy provisioner's role-before-profile order. It copies one row for every `staff_profiles.role_id`. Imported rows have a null assigner because the original actor is unknown. Their assigned time marks the backfill, which is distinct from the historical time the staff member received the role.

Post-commit legacy provisioning still writes through `staff_profiles.role_id`. For a future approved migration window, pause all legacy assignment and provisioning writers during migration and immediate parity validation. If legacy writes resume before the new reader cutover, rerun parity and reconcile under the same write freeze. Move to a single transactional compatibility writer before enabling new assignments or dynamic edits. Treat either representation as authoritative for a given release, with the other used only for comparison during the transition.

Rollback locks the affected tables. It requires an empty permission catalogue and grant table, exact assignment parity, unknown assignment actors, and the original backfilled values for role code, system classification, active status, and deactivation date. If rollback is needed after later writes, freeze grants and review the differences before deciding how to recover. Keep the legacy provisioning writer and the existing Admin session protocol while this rollback window is open.

## Catalogue policy

Review the proposed catalogue and default roles together. Each entry separates its operational assignability from whether an API currently exists. The operational permissions are reserved for future staff APIs. The protected entries labeled implemented describe capabilities already available through fixed Admin authorization and do not install grants. The two proposed roles are absent from the migration SQL. In particular, availability changes, stock adjustments, deactivation, inventory corrections, exports, and business-wide Café sales data remain separate approval decisions.

## Isolated rehearsal

From `backend`, point `FITPOD_STAFF_SESSION_PG_BIN` at the directory containing an existing local PostgreSQL distribution and run:

```powershell
node --test --test-concurrency=1 tests/staffRbacExpansion.postgres.test.js
```

The test helper initializes a new temporary cluster, binds it to loopback, and checks the connected server's data directory, address, and database before fixture SQL. The Phase 02 test initializes UUID-based legacy tables and applies the original session migration in that verified fixture. It creates synthetic identities, checks assignment parity and a pre-existing Admin browser family, exercises constraints and guarded rollback, and tests a late migration error. A configured application database URL is not used by this test.

The Phase 02 migration remains outside the auth migration runner. Reconfirm the database target and take a fresh catalogue baseline before any later approval to apply it outside the isolated rehearsal.
