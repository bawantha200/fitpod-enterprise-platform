# Admin User Management

## Scope and implementation

The existing /admin/users route previously edited sample customers and roles in local state. The dashboard now counts public.users where user_type = CUSTOMER and deleted_at is null. The four cards always cover that full population. Search and filters affect the result count and pages. Deactivation is a terminal account status. It keeps the identity and email reserved, leaves deleted_at alone and retains the customer in the deactivated count. Independent soft deletion hides the account from all five endpoints. Staff and Admin identities stay under Staff management.

Files relative to the repository root

- web-app/src/admin/features/user-management/models/userManagementModel.js contains display labels and the Admin session request adapter.
- web-app/src/admin/features/user-management/viewmodels/useUserManagement.js handles cancellable loading, debouncing, refresh and mutation state.
- web-app/src/admin/features/user-management/views/pages/UserManagementPage.jsx renders the existing dashboard route, responsive results and shared Dialog.
- backend/src/app.js mounts the module before the global body parser.
- backend/src/modules/staff/routes/customerManagementRoutes.js provides the router and HTTP controller, following Staff management's inline endpoint pattern.
- backend/src/modules/staff/services/customerManagementService.js validates query fields, status transitions and grants.
- backend/src/modules/staff/repositories/customerManagementRepository.js contains the SQL and transaction.
- backend/scripts/check-customer-management-test.cjs verifies the pinned test branch and reports schema metadata only.
- backend/tests/customerManagement.postgres.test.js and web-app/tests/customerManagement.browser.mjs run the isolated qualification. Screenshots are in verification/user-management.

## Security and activation

The module uses the existing Admin identity, session and revocation checks. Reading requires the verified Admin session and `admin.users.read`; there is no per-user environment read allowlist. This does not grant reads to accounts lacking that permission. During the coordinated schema rollout, writing additionally requires `admin.users.manage` and membership in `FITPOD_CUSTOMER_ADMIN_WRITE` (a comma-separated UUID allowlist, empty by default). Keep it empty until the migration and writer readiness gates pass. Restart the backend after changing the temporary write allowlist.

Set ADMIN_SESSION_ORIGIN to the exact HTTPS origin without a trailing slash. FITPOD_SHARED_STAFF_ADMIN_ORIGIN is the fallback when the Admin session origin is unset. Preserve its Host through the proxy. Cross-origin requests and writes without a matching Origin fail. Calls use the existing Admin session.request transport. Responses are non-cacheable. The main application pool is used because the dedicated fitpod_staff_runtime role explicitly prohibits customer identity changes. Do not weaken that trigger or enable shared acceptance mode.

## API

All paths below are relative to /api/admin/users. Normal success responses contain success, message and data. Session denials use the Staff middleware format. The status endpoint requires JSON.

| Method | Path | Result |
| --- | --- | --- |
| GET | /stats | total, active, suspended, deactivated |
| GET | / | items and total from the same database statement |
| GET | /{id} | Customer, phone, birthday, age, updated, opaque version, canManage and allowed reasons |
| PATCH | /{id}/status | Committed status |
| GET | /{id}/audit-logs | Latest 50 customer status changes, newest first |

List parameters are search (literal substring of name, email or UUID, at most 150 characters), type (CUSTOMER), status (ACTIVE, SUSPENDED, DEACTIVATED), method (google, password, both, unknown), sort (registered, name, email, status), direction (asc or desc), page (1–10000) and limit (1–100). Defaults are registration descending, page 1 and 20 items. The page requests 10. Empty filters include all permitted values. A UUID tie-breaker stabilizes pagination. Search does not change login email normalization.

The method reports stored Google mappings. A bcrypt-shaped hash counts for an account with Google only when customer_password_confirmed is true. The login service independently verifies provider provenance. Verification comes from email_verification_status. Null means unknown. Initials avoid fetching private profile images. No body measurements, last-login estimates or authentication secrets are returned.

Pass the unmodified version from the current detail response. Example request bodies

~~~json
{"status":"SUSPENDED","version":"<detail version>","reason":"Security review"}
{"status":"ACTIVE","version":"<new detail version>"}
{"status":"DEACTIVATED","version":"<new detail version>","reason":"Customer request"}
~~~

Active customers may be suspended or deactivated. Suspended customers may be activated or deactivated. Reasons are restricted to Security review, Policy violation, Customer request or Administrative review to keep private notes out of the log. Activation records Suspension lifted. The actor is rechecked under a shared lock, the customer is locked FOR UPDATE and stale versions or invalid transitions return 409. Each transition rotates customer_session_version and clears outstanding recovery rows. Existing logout revocations remain intact. Old JWTs cannot become valid again. Status, version, recovery cleanup and the staff_management_audit insert commit together. The row includes actor_id, target_id, customer.status_changed, before_values, after_values, generated correlation_id and database occurred_at. No audit mutation endpoints exist.

HTTP errors include 400 for validation, 401 for missing or invalid credentials, 403 for insufficient access or origin, 404 for inaccessible targets, 409 for conflicts, 429 for throttling, 500 for unexpected storage failure and 503 for unavailable Staff verification. Reload the customer after a conflict or ambiguous network outcome.

## Qualification and database proposal

The approved test endpoint ep-broad-math-aopbqy5h identified itself over verified TLS as fitpod_db on br-empty-thunder-aomginpm in a read-only transaction. The three statuses, customer identity fields, profile fields, provider mappings, revocations and recovery schema were visible. roles only exposed id, name, description and created_at. staff_management_audit, staff_roles, permissions and role_permissions were absent or inaccessible. The test credential has broad table privileges on the visible tables. It is unsuitable as proof of least-privilege production access.

No new parallel table, status column or index is proposed. For a legacy environment the database proposal is to provision the existing Staff RBAC and management schema through the Staff owner's approved deployment process on a compatible test target. Required objects include roles.code, is_active and is_system plus the existing staff_management_audit definition. The disposable fixture applies the shared Staff and protected Admin cutover migrations before rehearsing the Customer Management SQL. See the [team integration migration review](./team-integration-migrations.md) for the recovery prerequisite, restricted audit view and rollback procedure. Neither isolated SQL nor the production-pinned shared migration runner is appropriate for this Neon test branch. A branch-compatible deployment needs separate approval. No Neon migration or grant was run.

Review runtime permissions before activation. Require only the necessary identity and role reads and row locks, customer status, updated_at and session-version updates, reset invalidation, and audit insert and authorized reads. Deny audit UPDATE and DELETE to the application role. Verify the shared audit retention and backup policy and all deployed customer JWT readers before enabling writers. Disable writes by clearing the temporary write allowlist and restarting; if the reader is incompatible with the schema, restore the reviewed compatible application revision while ingress is protected. Retain all records, session versions and audit history. Never restore old session versions or drop populated audit tables to revert the feature.

The integrated customer launcher restricts writes to auth and friends. Port 5004 stopped responding during qualification and the 5173 health check did not confirm the test header. Keep this environment's maintenance restrictions unchanged. The isolated test below starts its own Express and PostgreSQL instances and renders the Admin layout without touching those ports. Live Admin login and mutations were not exercised.

No booking, participant, wallet, payment, refund, friendship or cafe rows are changed. Active reservations may still occupy capacity, pending payments may complete through their existing processing, and the customer cannot use authenticated self-service while restricted. Booking, finance and support owners need to agree on handling attendance, cancellations, unsettled balances and refunds. The fixture checks unchanged marker tables for these domains, plus actual profile and mapping rows. It does not run settlement jobs or payment integrations.

## Run and test from the repository root in PowerShell

Use installed backend and web-app dependencies, PostgreSQL 18, Node 26 and Chrome. The browser flag adds a headless run against the same disposable API. It uses a test session context and controlled Google verifier, injects failures for retry checks and captures screenshots. No live identity provider or email delivery is involved.

~~~powershell
npm install --prefix "$env:TEMP\fitpod-users-tools" playwright-core --no-audit --no-fund
$env:NODE_PATH="$env:TEMP\fitpod-users-tools\node_modules"
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_USER_BROWSER='1'
node --test backend/tests/customerManagement.postgres.test.js
Remove-Item Env:FITPOD_USER_BROWSER
node --test backend/tests/customerManagement.postgres.test.js
node backend/scripts/check-customer-management-test.cjs
web-app\node_modules\.bin\eslint.cmd --no-config-lookup --rule "no-unused-vars: [error, {argsIgnorePattern: '^_'}]" --rule "no-unreachable: error" --rule "no-dupe-keys: error" backend/src/modules/staff/routes/customerManagementRoutes.js backend/src/modules/staff/services/customerManagementService.js backend/src/modules/staff/repositories/customerManagementRepository.js backend/tests/customerManagement.postgres.test.js backend/scripts/check-customer-management-test.cjs web-app/tests/customerManagement.browser.mjs
Push-Location backend
node --test test/customerIdentityOnly.test.cjs test/customerPasswordlessLogin.test.cjs test/customerProfile.test.cjs test/passwordRecovery.test.cjs tests/staffSession.test.js tests/staffPermissionPolicy.test.js tests/staffPersistentSession.test.js tests/staffLogin.test.js
node --test test/staffAuthorization.test.cjs test/staffAuthorization.http.test.cjs test/staffAuthorization.security.test.cjs
npm run test:track-b
npm run test:track-b42
Pop-Location
Push-Location web-app
node --test tests/adminBrowserSession.test.js tests/adminPersistentSession.test.js tests/adminSession.test.js tests/unifiedAdminRouting.test.js
node_modules\.bin\eslint.cmd src/admin/features/user-management
npm run build
Pop-Location
~~~

The metadata command requires the existing isolated test configuration. It refuses other endpoints. The PostgreSQL test skips if FITPOD_STAFF_SESSION_PG_BIN is missing. For a future approved environment use the existing HTTPS Admin application at /admin/users after the database and authorization prerequisites above have been verified. Do not point the default development command at a shared database for qualification.
