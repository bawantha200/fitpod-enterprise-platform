# Administrator production migration package

Target: Neon project `young-morning-07785860`, branch `br-green-sunset-ao1gag58`, database `fitpod_db`.

Read-only production preflight confirmed one eligible legacy Admin, no protected Admin roles and zero effective readable columns in the five promotion tables. Qualification has 56 Super Admin grants, 11 System Admin grants and all 37 approved promotion column grants. Use `20_cafe_read_grants.sql` for those exact column-level reads on `fitpod_shared_runtime`. Table-wide reads, writes and grant options are outside this remediation.

## Order

1. `00_preflight.sql` (read-only, owner session; abort on any mismatch).
2. `10_phase02_admin_rbac.sql`, setting `fitpod.admin_super_ids` to the existing eligible `admin@fitpod.lk` UUID and preserving existing Staff/Custom Role rows.
3. `20_cafe_read_grants.sql` (the reviewed 37-column, column-level remediation).
4. `30_admin_audit_view.sql`.
5. `35_admin_writer_role.sql` (create with `NOLOGIN`; password provisioning is a separate reviewed Neon operation).
6. `40_legacy_role_change_revoke.sql`.
7. `50_admin_setup.sql`.
8. `60_admin_lifecycle.sql`.
9. `70_admin_dual_approval.sql`.
10. `80_postflight.sql` (read-only).

Verify every SQL file with the colocated `SHA256SUMS`. Open a direct, verified TLS and channel-bound owner session and verify the project, branch, database and login before applying any file. Set the explicit legacy Admin UUID selection in the same session as Phase 02. Freeze Admin login and refresh traffic at every ingress, drain in-flight work, and capture and verify a fresh recovery point immediately before cutover. Phase 02 revokes both persistent Admin session families. Confirm replacement backend and frontend deployment control before starting the freeze. Keep the writer `NOLOGIN` and the production writer application flag disabled through deployment. Email-dependent setup and reset remain disabled.

## Rollback

Use `rollback/70_admin_dual_approval.sql`, then lifecycle, setup, legacy revoke, audit view, Cafe grants, and Phase 02 in reverse dependency order. Drop the writer last with `rollback_admin_writer_role.sql`. Rollback is guarded and transactional, but is data-dependent: protected administrator records, audit history, approval requests, or newly issued credentials must be preserved and reviewed rather than deleted. The Phase 02 rollback must not be used after unrelated production role/permission changes without an owner-approved data reconciliation.

## Evidence and approval gates

- The final candidate uses `origin/main` at `d8a06fb6b48c645ad162f1850f00b15747c41b65` and the Phase 04 checkpoint at `1abd462f79186c662b5953f2017b2e9907740f69`, including its Phase 02 and 03 ancestors.
- Neon historical schema lookup succeeded at `2026-12-31T13:46:46Z` on the production branch. The project retention window is six hours. This point establishes historical access during verification. At cutover capture a new timestamp and LSN after the drain, confirm it is readable, and record who can recover the database and roll back the deployed services. Restoring a branch can discard later business writes.
- Zero legacy Admin sessions were within their idle window at the last read-only check. A zero count does not freeze new issuance. The cutover gate requires control of the existing Render backend and Vercel frontend, an Admin ingress freeze, and confirmation that login and refresh handlers have drained. Current access verifies the database only. Production writes and publication remain on hold.
- Before reopening Admin ingress, verify the 56/11 grant sets, the 37 Café reads, the disabled writer, and revocation of legacy sessions. Deploy and verify both application surfaces with the same Admin session protocol and approved HTTPS origin. Smoke-test the original Super Admin, unauthorized routes, health, and read-only Customer, Booking and Café paths.
- Dependency verification passed 72 affected web tests and 54 affected mobile tests. Backend and web production dependency audits reported zero findings. The unchanged mobile tooling findings are tracked separately from the Admin web/backend deployment. Fresh installation succeeded for all three packages. The qualification backend and its web proxy returned HTTP 200, and unauthenticated Administrator Accounts returned HTTP 401.

Disposable PostgreSQL Admin/RBAC, lifecycle, dual-approval, session-revocation, Track-B isolation, frontend build, and focused module regression evidence already exists for the reviewed implementation. It does not substitute for production preflight. A fresh recovery point, production owner credentials, exact ACL/function-EXECUTE snapshots, and postflight verification are mandatory. No production writer or account bootstrap is authorized by this package.
