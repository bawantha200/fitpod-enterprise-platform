# Unified Staff Portal Phase 04 isolated management

The Admin portal uses its existing provider and protected layout for `/admin/staff` and `/admin/roles`. Both links are in Common Administration and retain the current business workspace. The new management views and Staff password setup use the existing logo and **.FitPod** display. The Admin and Customer authentication implementations and production API composition remain as they were. The isolated host mounts the new backend routes with the existing Admin bearer guard.

## Operational behavior

Staff Management lists only Staff accounts, with server-side name/email/employee-code search, pagination, status and role filters. Authorized Admins can inspect details and effective permissions, create accounts, edit name/phone/joined date, remove or add several operational roles in one request, suspend/reactivate accounts and permanently deactivate them in the isolated UI. Canonical email and the employee code are validated at creation and kept stable in the management editor. Deactivation is terminal in this interface. Credential recovery after setup is a separate operation awaiting policy.

Initial account creation writes the account, profile, role assignments, setup credential digest and audit event atomically. Newly managed profiles have a null legacy role. A pending account has an unusable password field until the verified owner redeems a 256-bit, one-use code and chooses an individual password. Setup codes expire after 15 minutes, stay out of URLs and persistence in the browser, and are returned only on issue to the Admin. The owner enters the code at `/staff/setup`, chooses a password under the existing Staff length and UTF-8 policy, and then signs in normally. The Admin can replace a code for a still-pending active account. Suspension and deactivation invalidate any outstanding code and revoke Staff sessions. Reactivation requires a fresh sign-in. Isolated verification uses synthetic identities and direct handoff. Production delivery, identity verification, reset and password-change policy and lost-code recovery approvals remain pending. [OWASP credential setup guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

Roles & Permissions lists active/inactive roles, their stable codes, editable display details, assigned Staff, and members' effective permissions. Operational role deactivation immediately removes its contribution to subsequent effective-permission calculations while preserving assignment history. The catalogue picker groups by module and resource and searches by name or code. It identifies protected, retired, policy-held, implemented and reserved entries.

## Catalogue decisions

All 56 proposed codes remain visible for review. The isolated fixture installs only the standard operational grants in the Phase 02 proposal as assignable. The live implemented group consists of `cafe.menu.read`, `cafe.categories.read`, and `cafe.menu.set_availability`. Standard operational permissions for future features may be granted as reserved access. Their routes still show the existing unavailable state until qualified APIs are implemented. Optional exports, corrective or controlled Inventory actions, POS tender/receipts, and cancellation, refunds and finance remain outside custom role grants. Manual Accept/Reject remains retired. `ADMIN` and the compatibility anchor `CAFE_STAFF` are protected in the editor. `CAFE_OPERATOR` and `INVENTORY_OPERATOR` use the reviewed 9 and 15 grants, respectively, and are editable. Custom roles can combine approved permissions across modules.

## HTTP contracts

The isolated Admin routes are under `/api/admin` and require the existing valid Admin access bearer, current identity, and same-origin mutations. Responses return `{data}` or a sanitized error. Mutation payloads accept only the listed fields. Versioned writes reject stale records with 409. Invalid payloads return 400, cross-context or protected access returns 401/403, and a missing resource returns 404.

| Method and path | Request and result |
| --- | --- |
| GET `/staff` | Optional `search,status,role,page`. Returns a page of 20 with summaries and total count. |
| GET `/staff/:id` | Returns Staff details, assigned roles, setup-pending status, record version and current effective operational permissions. |
| POST `/staff` | `{name,email,employeeCode,phone,joinedDate,roleIds}`. Returns 201 with the new account and one-time setup code and expiry. |
| PATCH `/staff/:id` | `{name,phone,joinedDate,version}`. Returns updated details. |
| PUT `/staff/:id/roles` | `{roleIds,version}`. Replaces editable operational assignments, including removal. Protected legacy/system assignments are preserved. |
| POST `/staff/:id/status` | `{status,reason,version}`. Status is ACTIVE, SUSPENDED or DEACTIVATED using the approved confirmation reasons in the interface. |
| POST `/staff/:id/setup` | Returns a replacement setup code for an eligible account that has yet to choose its password. |
| GET `/roles`, GET `/roles/:id` | Returns all role summaries, or role detail with permissions, member summaries, and version. Effective member permissions are retrieved via Staff details. |
| POST `/roles` | `{code,name,description,permissions}`. Code is unique, uppercase and stable. |
| PATCH `/roles/:id` | `{name,description,permissions,version}`. Replaces grants on an active editable role. |
| POST `/roles/:id/deactivate` | `{reason,version}`. Deactivates the role and retains assignments. |
| GET `/permissions` | Returns the complete catalogue with classification and assignability. |
| POST `/api/staff/auth/setup` | On the isolated Staff origin, accepts `{code,password,confirmation}` under the existing Staff request header. A valid one-time code returns 204. A replay or expired code is rejected. |

## Data and authorization boundaries

The additive isolated migration widens the role catalogue for custom codes, preserves legacy role-name anchors, adds editable display names, allows an expanded-only Staff profile, and adds setup, audit and Admin-invariant structures. The supplied aggregate check reports schema/invariant evidence without account identifiers. The rollback first verifies the fixture and refuses to remove real management audit history, expanded-only profiles, outstanding setup codes, custom roles or divergent assignments. The disposable tests execute forward, clean rollback, and forward before fixtures use the new authority, and confirm refusal after use.

The live legacy Admin guard still authenticates each management request. Mutations recheck the authenticated actor inside a transaction. The API protects legacy Admin accounts and system/compatibility roles and rejects protected or policy-held permissions before writing role grants. The isolated database serializes eligible-Admin-reducing user, profile and role updates/deletes with a common advisory lock and a shared guard row. A changing guard row rejects stale concurrent snapshots. Eligibility uses the active, nondeleted Staff account and protected legacy Admin role. Profile reparenting, role changes, status changes and deletions on those tables participate. This qualification covers supported API paths and the tested fixture SQL. Privileged operators with DDL, disabled triggers, logical replication, or writes through unqualified legacy processes remain separate control boundaries. Existing CLI and reconciliation remain the production compatibility path, and their exact parity contract must be retired separately before enabling expanded-only production accounts.

Audit records carry actor UUID, action, target UUID, before/after snapshots, timestamp and a generated correlation UUID. They commit or roll back with the privileged operation. The persistent Staff-management audit is separate from the current fixture-backed Admin Audit Logs display. Passwords, hashes, setup codes and session credentials are excluded from audit payloads. Audit retention, audit viewer integration and the least-privilege production database grants require separate review.

## Verification and handover

Set `FITPOD_STAFF_SESSION_PG_BIN` to the local PostgreSQL binaries. From `backend`, run `node --test --test-concurrency=1 tests/staffManagement.postgres.test.js tests/operationalStaff.postgres.test.js`. For Chrome, set `FITPOD_CHROME_BINARY` to the local binary and `FITPOD_STAFF_BROWSER_MODE=management` in the process, then run `node tests/adminSession.browser.mjs` from `web-app`. Test launchers verify the database, cluster directory, principal and loopback endpoint before applying schema. The browser authenticates with a real synthetic Admin, creates and assigns a role, onboards a new Staff account through the product and exercises live grant removal. Separate browser-v1 mode verifies unchanged Admin persistence.

Before developer handover, approve a dedicated isolated environment, create individually named accounts with verified initial-code delivery, and assign only the operational roles and grants each developer needs. Review effective permissions and expiry/deactivation ownership. Do not provision any production developer accounts. Phase 05 should qualify persistent recipes and stock reads with their developer, then agree on ingredient eligibility and ordering transaction boundaries with Café. POS payments, refunds, corrections, financial controls, and production activation remain separately gated.

## Changed files

| Area | Paths |
| --- | --- |
| Schema evidence | `backend/database/migrations/20261218_staff_management_isolated.sql`, `backend/database/rollbacks/20261218_staff_management_isolated.sql`, `backend/database/checks/staff_management_isolated.sql` |
| Backend | `backend/src/routes/staffManagementRoutes.js`, `backend/src/routes/operationalStaffRoutes.js`, `backend/src/services/staffManagementPolicy.js`, `backend/src/services/staffManagementService.js` |
| Admin entry points | `web-app/src/admin/layout/adminMenu.js`, `web-app/src/admin/layout/AdminLayout.jsx`, `web-app/src/admin/routes.jsx` |
| Management feature | `web-app/src/admin/features/staff-management/services/staffManagementApi.js`, `viewmodels/useStaffManagement.js`, `views/ManagementFields.jsx`, `views/StaffManagementPage.jsx`, `views/RolesPermissionsPage.jsx` (remaining paths relative to the same feature) |
| Staff credential setup | `web-app/src/staff/auth/StaffSetupPage.jsx`, `web-app/src/staff/auth/StaffLoginPage.jsx`, `web-app/src/staff/routes.jsx` |
| Tests | `backend/tests/fixtures/operationalStaffFixture.js`, `backend/tests/staffManagement.postgres.test.js`, `web-app/tests/adminSession.browser.mjs`, `web-app/tests/unifiedAdminRouting.test.js` |
| Handover | `backend/docs/staff-portal-phase-04-isolated.md` |

