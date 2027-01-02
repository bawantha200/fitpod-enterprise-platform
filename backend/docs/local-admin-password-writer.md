# Local Super Admin self-password writer

The development-only role `fitpod_admin_password_runtime` can execute precisely the two protected password wrappers. It cannot access application tables, perform general Admin setup/proof authorization or manage other administrator accounts. The pre-existing broad setup writer remains NOLOGIN. The wrappers call the reviewed 90-series routine and authorization checks without changing the old ACLs. Do not activate this credential on Render or any hosted environment.

The production 91-series role/routines were created and verified on 2027-01-01 after rollback-only qualification. The fresh snapshot request exceeded the snapshot quota; no snapshot or backup branch was deleted. Pre-change point: 2027-01-01T16:03:03.669Z, LSN 0/8CE6BF0. The activation has a 30-day LOGIN password expiry, 2027-01-31T16:04:16.610Z. Rotate/renew only with operator approval. The existing setup login remains disabled. No existing application records/grants were altered.

## One-time Windows setup

1. Stop the local backend. Apply the companion patch with `git apply --check` first. Do **not** re-run the 91 SQL on production; it is already applied.
2. In Neon Console, choose the existing production branch and database `fitpod_db`, then the new `fitpod_admin_password_runtime` role and the **direct** connection string. Copy it privately. Do not paste it in a chat or commit it.
3. From backend, use the following masked PowerShell input. The setup script verifies the actual connection, exact role, approved branch, verified TLS/SCRAM-PLUS and two-routine allowlist before atomically adding the verified-TLS connection URL (a sensitive credential) to the existing git-ignored .env. It does not change any other env setting. If the temporary file pattern is not ignored, add the exact `.env.local-password-*.tmp` pattern to the repository's local `.git/info/exclude`, then rerun the setup.

   ```powershell
   $s = Read-Host "Direct password writer connection URL" -AsSecureString
   $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
   try {
       $env:FITPOD_LOCAL_PASSWORD_SETUP_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
       node scripts/configure-local-admin-password-writer.cjs
   } finally {
       Remove-Item Env:FITPOD_LOCAL_PASSWORD_SETUP_URL -ErrorAction SilentlyContinue
       [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
       $s.Dispose()
   }
   ```
4. Run `npm run dev` normally. Independently start web using `npm run dev`. Sign in as Super Admin, change your own password, and verify fresh sign-in. Admin setup/lifecycle/approvals remain in their earlier state. Local self-password applies only in secure loopback development (not test, LAN, qualification or hosting).

The selected role must not be used as DATABASE_URL, a table writer or the old FITPOD_ADMIN_SETUP_DATABASE_URL. Never store the database owner credential in .env. For emergency disable, stop the local backend and use the separately reviewed 91 rollback (NOLOGIN). It retains the new wrappers, accounts and audit history.

Run `node --test tests/localAdminPasswordWriter.test.js tests/administratorSelfPassword.test.js` from backend. The qualification SQL checked invalid/missing proof, other account/session, System Admin rejection, authenticated password update, audit, session revocation and rollback. Actual Windows runtime must still be checked.
