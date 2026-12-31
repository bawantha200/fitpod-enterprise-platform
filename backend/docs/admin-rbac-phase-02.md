# FitPod Enterprise administrator RBAC Phase 02

The Admin portal uses the existing Staff identity, JWT and session infrastructure.
The database assigns administrator roles through both the profile anchor and its matching
junction row. The API intersects active database grants with the approved role catalogue
in [admin-rbac.phase-02.json](../database/catalogues/admin-rbac.phase-02.json).
The original operational Staff catalogue remains separate.

## Permission matrix and route coverage

All permission codes below have the prefix `admin.`. The regular Admin routers require
`portal.full_access` and the operation grant. Unclassified routes using the default
Admin guard require full access. The two scoped routers check the session and a specific
grant on every operation.

| API surface | Required grant or grants | Super Admin | System Admin |
| --- | --- | --- | --- |
| `/api/admin/auth` | Verified identity and `portal.access` after cutover | Yes | Yes |
| `GET /api/admin/monitoring/pods` | `pods.monitor` | Yes | Yes |
| `POST /api/admin/pods/:id/maintenance` | `pods.maintenance` | Yes | Yes, ID and status only |
| `GET /api/admin/monitoring/bookings` | `bookings.monitor` | Yes | Yes, pod, status and time window |
| `GET /api/admin/monitoring/orders` | `cafe_orders.monitor` | Yes | Yes, 24-hour counts by status |
| `GET /api/admin/monitoring/booking-configuration` | `booking_config.monitor` | Yes | Yes, timezone and intervals |
| `GET /api/admin/monitoring/inventory` | `inventory.monitor` | Yes | Yes, stock and minimum quantities |
| `GET /api/admin/monitoring/health` | `system.health` | Yes | Yes, API and database response |
| `GET /api/admin/monitoring/events` | `system.events` | Yes | Yes, 24-hour session revocation counts |
| `GET /api/admin/monitoring/settings` | `system.settings` | Yes | Yes, chatbot and support configuration flags |
| `GET /api/admin/monitoring/integrations` | `system.integrations` | Yes | Yes, local schema availability |
| `/api/admin/bookings` including calendar and summary | `bookings.read` | Yes | Denied |
| Booking export preview and CSV | `bookings.export` | Yes | Denied |
| Booking rules reads and preview | `booking_config.read` | Yes | Denied |
| Booking rules publish, replacement and cancellation | `booking_config.publish` | Yes | Denied |
| Pod booking configuration | `booking_config.read`, `booking_config.update` | Yes | Denied |
| Booking pricing | `pricing.read`, `pricing.update` | Yes | Denied |
| Full pod reads, creation and editing | `pods.read`, `pods.update` | Yes | Denied |
| `/api/cafe/admin/items` and categories | Action-specific `cafe_menu.*` and `cafe_categories.*` | Yes | Denied |
| Cafe promotions | `promotions.read`, `promotions.update` | Yes | Denied |
| Cafe orders and reports | `cafe_orders.read`, `cafe_sales.read` | Yes | Denied |
| Website content, image upload and publishing | `cms.read`, `cms.update`, `cms.publish` | Yes | Denied |
| Chatbot settings, knowledge, approval and publication | `chatbot.read`, `chatbot.update`, `chatbot.publish` | Yes | Denied |
| Staff, setup, status and operational assignment management | `staff_accounts.read`, `staff_accounts.manage` | Yes | Denied |
| Roles and permissions | `roles.read`, `roles.manage` | Yes | Denied |
| `PUT /api/admin/staff/:id/admin-role` | `admin_membership.manage` and current Super Admin | Yes, other protected accounts only | Denied |

The matrix describes role eligibility. The separate booking publication startup
gate keeps publication disabled on the qualification branch.

Payment, wallet, refund, security, audit and user-management codes reserve Super Admin
capabilities for corresponding administrative operations. The existing customer payment,
wallet and booking routes retain their own authentication and settlement checks.
Operational Staff setup and Cafe Staff authentication retain their separate portals.
The integration endpoint reports local schema presence. External service availability
requires a separate integration probe. The technical event endpoint exposes aggregate
session events only.

## Qualification completion

On the approved qualification branch `br-late-frost-aowmpi1h`, the four
restricted runtime roles connected successfully. Backend and web startup passed,
the HTTPS proxy returned HTTP 200 for health, and all 50 focused regression tests
passed. A live sign-in returned the `SUPER_ADMIN` role, and the user manually
confirmed that the Admin dashboard loaded. Production was unchanged.

Live System Admin sign-in and scoped access still require verification with an
approved System Admin account. A separate developer still needs to verify
clean-checkout onboarding using the shared development environment files and
the documented HTTPS setup.

## Read-only preflight

Use a verified read-only connection to the intended database. Run this command with
the PostgreSQL client configured for that connection. Keep connection secrets out of
the command line and terminal history.

```powershell
psql -X -v ON_ERROR_STOP=1 -f backend/database/checks/admin_rbac_preflight.sql
```

Review the candidate UUID, email, employee code and eligibility with the account owner.
An eligible candidate has an active Staff account, a usable bcrypt hash, a matching
legacy Admin profile and assignment, and no pending setup or supplemental assignments.
Review the existing protected role and permission rows. Stop if a new role already exists,
an administrative permission is operationally assignable, or an operational role has an
administrative grant. The migration requires the existing Staff management, operational
portal and Admin session schema.

## Cutover and rollback

Before cutover, the legacy Admin role retains its original portal access. Stop Admin
traffic and drain all in-flight login and refresh requests on every instance before
applying the migration. Keep legacy token issuance stopped through cutover. Verify
that the application and database clocks agree. The forward
migration requires explicit UUID arrays in the same trusted connection as the migration.
Use a fresh connection and close it after the operation. The following examples describe
the values for a disposable fixture or a separately approved cutover.

```sql
SET fitpod.admin_super_ids = '{<approved-super-admin-uuid>}';
SET fitpod.admin_system_ids = '{<approved-system-admin-uuid>}';
```

Use `{}` for an empty System Admin list. Select at least one Super Admin. Duplicate,
overlapping, missing and ineligible selections abort the transaction. The forward file is
[20261229_admin_rbac.sql](../database/migrations/20261229_admin_rbac.sql).
All open Admin session families are revoked for both tab-v1 and browser-v1. Legacy Admin accounts outside the selection
retain their records with access disabled. Both token modes require the current
administrator role. Stateless tokens carry a per-profile version that rotates on role
and account changes. The session store binds persistent tokens and refresh credentials
to the role at issue.

The [rollback](../database/rollbacks/20261229_admin_rbac.sql) restores original
profile anchors and assignment metadata, retains audit records and revokes new sessions.
It refuses changed protected memberships. Before a rollback, stop Admin traffic and
drain in-flight requests. The database enforces a minimum of 15 minutes from the
cutover timestamp recorded in the protected guard row. If a legacy token was issued
after cutover, wait at least 15 minutes from that later issuance as well. Recheck
account approval because restoring legacy compatibility reopens
the legacy portal. Restart with the compatible application and verify fresh logins.
The shared application runtime needs access to the protected role-change function.
The operational Staff runtime stays outside that grant.

## Manual verification with synthetic accounts

1. Start a disposable PostgreSQL 18 fixture. Run the read-only preflight and record
   the approved synthetic account IDs. Apply the forward migration with one Super Admin,
   one System Admin and one unselected legacy Admin. Verify both new roles and matching
   profile and junction rows. Check the unselected account receives HTTP 401 at login.
2. Sign in at `/admin/login` with each approved account. Check `GET /api/admin/auth/me`
   for the expected role. For System Admin, open `/admin/dashboard`, `/admin/roles`,
   `/admin/bookings` and `/cafe-portal/admin/menu` directly. Each should show the
   restricted session screen and a sign-out button.
3. Use each account's bearer token against every monitoring route in the matrix.
   Inspect the JSON for absent customer identifiers, prices, payment data, device
   credentials and contact details. Test pod maintenance with a free synthetic pod and
   `{"maintenance":true}`, then restore it with `{"maintenance":false}`.
4. With the System Admin token, call booking export, pricing, Cafe reports, Staff,
   roles and publishing endpoints. Expect HTTP 403, including with a forged role header.
   Check anonymous requests and customer or Cafe tokens receive HTTP 401.
5. With the Super Admin token, check booking reports, pricing, Staff and content pages.
   Obtain the target version from `GET /api/admin/staff/:id`. With management writes
   enabled, send `PUT /api/admin/staff/:id/admin-role` with
   `{"role":"SUPER_ADMIN","version":"<current-version>"}`. Expect HTTP 204 for
   another protected account. Verify the old access and refresh credentials fail.
   Reauthenticate and verify the new role. Check self-change and System Admin attempts
   receive HTTP 403. Confirm the last eligible Super Admin cannot be suspended.
6. Check refresh, logout and expired-session recovery in both persistent protocols.
   Use a separate untouched disposable cutover for rollback. Verify restored
   assignments, unchanged password hashes, retained session history and fresh legacy login.

The restricted System Admin screen was the Phase 02 boundary. See the
[Phase 03 qualification record](admin-rbac-phase-03.md) for the shared operational
dashboards and subsequent authenticated verification.
