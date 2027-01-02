# Super Admin password reset

## Workflows and boundaries

- **Operational Staff:** Staff Management → select an active, already-set-up account → Reset password → choose a reason → confirm. A fresh 15-minute setup code is displayed once. Give it privately to the verified Staff member; the existing Staff setup page issues their new password under the unchanged eight-character minimum, bcrypt byte limit and breach-screening policy. The prior password is replaced by the existing setup-pending sentinel; existing password-change triggers revoke Staff sessions in the same transaction. A lost/expired code can be replaced using the existing setup reissue action. Role assignments, grants, account status and profile fields are unchanged. Suspended, deactivated and protected administrators are excluded.
- **System Admin:** Administrator Accounts already contains the separately protected credential-reset workflow. It requires a verified browser session, the acting Super Admin's current password, the existing security capability and verified reset email delivery. Keep the stronger Admin policy and existing approval requirements intact. This patch does not enable disabled Administrator Setup capabilities or bypass approval for other Super Admins. No direct reset of one's own Super Admin account is added.
- **Customer:** User Management → details → Reset password → reason → Send reset email. Only the fixed registered email is eligible; no alternate address, temporary plaintext password, token, or digest is returned to the Admin. Existing public self-recovery remains available under its previous policy. Only active customers with an existing email/password credential (including linked Google+password users) are eligible. Google-only accounts use their existing Google recovery. Current customer credentials and sessions stay valid until successful single-use redemption, when the session version is rotated. This is intentional: merely requesting an email does not lock a customer's account. No payment or wallet records are accessed.

Both new administrative endpoints require literal SUPER_ADMIN and existing security/management grants. Customer management also retains the existing configured writer allowlist and approved HTTPS origin. No new RBAC role or role grant is introduced. The Staff mutation rechecks the live role, grants, target eligibility and version in the existing guarded transaction. Customer issuance rechecks the role and grants in scoped PostgreSQL routines. The reason and actor/target IDs are persisted in existing audit storage, with no password, setup code or token. A customer issuance audit means requested, not delivered or completed.

## Qualification and activation

Operational Staff reset uses the existing Staff runtime grants, session-revocation trigger and setup table; no new migration is needed for that part.

Customer recovery needs the new, separately reviewed proposal:
`backend/database/proposals/20270101_super_admin_customer_password_reset.sql`. It creates four scoped routines executable by the existing shared runtime and two private helpers. It neither grants direct recovery-table access nor changes existing role assignments. The existing Customer Management audit view exposes the additional requested event. The migration is guarded for the disposable fixture or the pinned production target with explicit approval; do not run it against a different database by disabling the guard.

The customer button remains unavailable until the existing writer gate, verified Brevo delivery configuration and the scoped routines are available. Never use the real customer email provider for automated tests. The public route uses the new scoped routines when available and otherwise retains its existing recovery path; restricted installations without direct token-table grants require the new proposal for end-to-end recovery.

The administrator reset workflow is independently gated by the existing Administrator Accounts capability, verified delivery, and session configuration. Report any missing capability; do not weaken or reroute this workflow through Staff setup.

Before any production migration, use the existing cutover/backup procedures and a disposable fixture. Run targeted tests:

```powershell
cd backend
node --test tests/superAdminCredentialReset.test.js
# Set FITPOD_STAFF_SESSION_PG_BIN to the installed PostgreSQL bin folder first.
node --test tests/adminRbac.postgres.test.js tests/customerManagement.postgres.test.js tests/operationalStaffPassword.test.js
cd ../web-app
npm.cmd run build
```

Verify the PostgreSQL-backed suites did not skip: they start isolated loopback databases, not the configured Neon application database. Do not provide production credentials. Test the intended Admin and restricted roles with synthetic accounts. Never use a real customer email address or reset a real Staff credential merely for QA.

The rollback proposal drops only the new routines and intentionally retains the expanded audit view, prior recovery records, credential changes, and session versions. Disable/drain affected endpoints first. It does not restore old passwords or undo revoked sessions. No production operation is performed by applying the code patch.
