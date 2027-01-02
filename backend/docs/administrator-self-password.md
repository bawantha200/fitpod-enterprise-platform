# Super Admin self-service password change

Click the account/avatar with the key icon in the Admin header. Only a
SUPER_ADMIN with the existing full portal, membership and security permissions
sees the control. Current password, new password and confirmation are required.
The server accepts only the authenticated actor and a live persistent Admin
session; there is no target account parameter. The updated Administrator setup policy (8 characters minimum, 72 UTF-8 bytes maximum,
matching confirmation, no repeated patterns/control or formatting characters)
also governs this flow. This owner-approved change replaces the earlier
15-character Admin minimum. Admin setup/reset completion uses its independent
Administrator validator rather than the shared operational Staff validator.
The existing operational Staff policy is unchanged. Existing passwords remain
valid; no password hashes or database schema need to change for this policy
update. Encourage longer unique passwords and MFA for privileged accounts.

The service uses the existing separate authentication and protected writer
pools, origin guard, limited bcrypt work and dedicated 5/minute IP rate limit.
The writer obtains a single-use proof bound to actor, session, auth version and
the digest of the replacement bcrypt verifier. The database routine rechecks
that proof and current Super Admin authority while locking the actor's identity.
The existing password-update trigger rotates the auth version and revokes
persistent and legacy sessions in the same transaction as the audit event
`admin.password_changed`. Neither plaintext nor a hash is stored in audit
history. Successful clients sign out and require a fresh login.

## Qualification and release (not automatically executed)

* Run `node --test tests/administratorSelfPassword.test.js` from backend.
* With the existing local PostgreSQL fixture configured through
  `FITPOD_STAFF_SESSION_PG_BIN`, run the new
  `Super Admin self-password change` case in
  `tests/adminRbac.postgres.test.js` and the original Admin/Staff regression
  tests. Use only the disposable database; the test never uses production URLs.
* Run the Web build and test the modal at desktop and mobile widths.
* This feature requires the reviewed SQL
  `database/production/admin/90_admin_self_password.sql`, on the explicitly
  approved branch and as owner, after the original Admin setup/lifecycle/dual
  approval migrations. The production script intentionally rejects other
  targets. For a qualification clone review its target guard separately; do not
  bypass the guard or point testing at production. Verify its checksum using
  `SELF_PASSWORD_SHA256SUMS`. The original 80-series checksums are untouched.
* Existing app revisions with the nine-routine writer allowlist must not run
  while the new tenth routine is granted. Coordinate with the operator, stop
  affected writers, verify prerequisites and recovery, then apply the SQL and
  start the compatible backend using the existing restricted Admin writer
  configuration. The new backend accepts the original nine-routine set before
  migration and the exact ten-routine set afterward. No new database login or
  direct table grant is needed. The old 80_postflight routine count of nine is
  historical; after this migration verify ten, with the exact new routine ACL.
  Do not enable the production writer in normal local development or weaken its
  TLS/endpoint guards to test this feature.
* Until the migration and restricted writer are available the modal indicates
  that password changes are disabled. No account changes occur on application
  startup or during migration. Password changes require an authenticated
  Super Admin to submit their own current password.
* Rollback: stop the new writer and run
  `database/production/admin/rollback/90_admin_self_password.sql` only with
  separate authorization. This removes the new routine and restores the old
  helper allowlist. It deliberately preserves the widened audit constraint,
  existing audit events, changed credentials and revoked sessions. Never
  restore an old password or revive sessions just to roll back the UI.
