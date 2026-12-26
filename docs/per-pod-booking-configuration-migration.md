# Per-pod booking configuration migration

The migration is intentionally not part of backend startup. It requires an
operator-approved migration-role connection and verifies the exact database,
Neon branch, TLS authorization and `neondb_owner` session before applying
`backend/database/migrations/20261226_per_pod_booking_configuration.sql`.
The legacy global-only active-default index is checked and replaced by two
scoped indexes: one global template (`pod_id IS NULL`) and one per pod
(`pod_id IS NOT NULL`). Existing pricing rows are not rewritten and existing
booking/payment references are not touched.

From `backend`, run this only in an approved maintenance context after the
protected secret provider has populated `FITPOD_MIGRATION_DATABASE_URL` in the
current PowerShell process. Do not paste a credential into the command or save
it in a file.

```powershell
$ErrorActionPreference = 'Stop'
if (-not $env:FITPOD_MIGRATION_DATABASE_URL) { throw 'Set FITPOD_MIGRATION_DATABASE_URL through the approved secret provider first.' }
$env:FITPOD_PER_POD_MIGRATION_BRANCH_ID = '<approved br-branch-id>'
$env:FITPOD_PER_POD_MIGRATION_APPROVAL = "fitpod_db:$($env:FITPOD_PER_POD_MIGRATION_BRANCH_ID):per-pod-booking-configuration"
node .\scripts\apply-per-pod-booking-configuration.cjs
Remove-Item Env:FITPOD_MIGRATION_DATABASE_URL, Env:FITPOD_PER_POD_MIGRATION_BRANCH_ID, Env:FITPOD_PER_POD_MIGRATION_APPROVAL -ErrorAction SilentlyContinue
```

The runner begins the transaction, performs migration and verification, and
commits only after the pre-commit checks pass. Any failure rolls back; an
uncertain commit is reported and is never retried automatically. Diagnostics
include sanitized SQLSTATE, constraint, table and migration stage.

The command fails closed on missing or mismatched target identity, unverified
TLS, an incorrect role, lock/statement timeout, partial pricing state, or a
post-check showing changed booking/payment counts, missing per-pod config, or
missing global/per-pod active defaults. It does not terminate sessions, modify
credentials or replay writes. Review the printed aggregate verification before
restarting any application process.
