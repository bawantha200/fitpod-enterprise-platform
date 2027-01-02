# Device-authorized rolling Admin password writer

The local Windows writer credential remains valid for at most 30 days. The
normal `npm run dev` launcher checks the live expiry and only renews when seven
days or fewer remain. A successful renewal generates a different high-entropy
credential, consumes one single-use device proof, and sets another 30-day
lease. Typical daily development renews roughly every 23 days, not every start.

The independent 64-step renewal chain is generated on the device. Its seed,
current connection URL and any staged replacement are protected using Windows
DPAPI CurrentUser in the local user profile outside the repository. Only the
one-way enrollment digest is shared for database registration. The chain
supports 64 successful renewals; an exhausted chain or a laptop inactive until
its writer expires requires separately authorized manual recovery. Do not store
a production owner connection URL or Neon management key in this state.

The database rotation function can change only the dedicated local Admin
password writer. It checks a valid non-expired restricted login, remaining lease,
the exact one-time device preimage, absence of concurrent writer sessions, and
non-logging query settings. The database stores only the current chain anchor
and remaining count, not the seed. The old production setup writer remains
NOLOGIN. No existing account, payment or operational grants change. Local
startup rolls forward from a staged encrypted replacement after a successful
but interrupted rotation. If the writer cannot be verified, ordinary backend
startup continues with the Admin password change feature disabled.

## One-time device enrollment

1. Stop the local backend. Apply the companion patch with `git apply --check`.
2. From `backend`, run `node scripts/local-admin-password-rotation.cjs --enroll`.
   It verifies the existing scoped writer, creates encrypted device state,
   clears only the previous writer URL in the ignored .env after readback,
   and prints `ENROLLMENT_DIGEST=...`. Send only that digest to the operator.
   It is not a usable credential. Do not send the protected file or any URL.
3. The approved database operator validates the digest, rehearses the migration
   and applies `92_local_admin_password_rotation.sql` with the digest substituted
   into the placeholder. Do not run the placeholder SQL directly. Backend
   remains stopped during the ACL update.
4. Run `npm run dev` normally. While migration is pending, the protected existing
   writer still works. No extra prompts in normal daily use. For LAN, test,
   qualification or hosting, renewal is not enabled.

Qualification used a synthetic writer on the existing Admin qualification branch,
not the production writer. Actual role login, wrong-proof denial, successful
rotation, consumed proof, fresh role login/status and replay rejection passed.
The test login is disabled. The source-copy unit tests cover no-op startup,
staging, crash recovery, and fail-closed behavior; Windows DPAPI enrollment
and the actual local startup still require the device-side check.

Rollback: stop the local backend; the reviewed rollback removes the two
rotation routines and leaves the current writer password/expiry and protected
enrollment state intact. No account passwords or sessions are restored.
