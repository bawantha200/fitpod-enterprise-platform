# Café database preflight — blocked before connection

Status: **BLOCKED — no database connection or query was made.**

The read-only preflight helper refused the configured `DATABASE_URL` because
its endpoint and `DATABASE_NEON_BRANCH_ID` match the repository's known
production target. The helper then tried only the separate non-production
`TEST_DATABASE_URL` path, but `TEST_DATABASE_URL` and
`TEST_DATABASE_NEON_BRANCH_ID` are not available in the process environment.
No credentials or environment-file contents were printed or recorded.

No Neon endpoint identity, TLS handshake, schema catalogue, record aggregate,
constraint/index, table-size, or privilege result is available. No report
containing live database findings was generated. The Café migration was not
executed or registered, and no database was modified.

## Required local configuration to retry

After the database owner identifies the approved non-production endpoint,
database name and Neon branch ID, configure only the following names in the
private local `backend/.env` using the team's approved secret manager/editor:

- `TEST_DATABASE_URL` — rotated credential for that non-production database;
  its connection URL must explicitly use `sslmode=verify-full`.
- `TEST_DATABASE_NEON_BRANCH_ID` — the branch ID confirmed by the owner in the
  Neon Console.
- `DATABASE_NEON_BRANCH_ID` — the branch ID corresponding to the existing
  primary comparison value in `DATABASE_URL`.

Keep the already configured `DATABASE_URL` as the primary comparison target;
do not copy it into `TEST_DATABASE_URL` and do not replace it with an
unapproved target. Never paste either URL in chat or a command line, and do not
add actual credentials to `.env.example`. Node loads `backend/.env` with the
documented command below; an explicitly set process environment variable takes
precedence over the file, so clear only accidental shell overrides before the
run. The helper reports missing variable names and redacted failure reasons,
not values.

Before connecting, the helper checks that both branch IDs are syntactically
valid and distinct, the test endpoint is a distinct non-production Neon
endpoint, and the configured TLS mode is exactly `verify-full`. The shared
database pool enables certificate validation; node-postgres supplies the
connection hostname for TLS identity verification. After TLS succeeds, the
first SQL query is limited to target identity and read-only state. A mismatch
causes rollback and stops before any schema or aggregate query. Optional
`FITPOD_ANDROID_DEV_DB_HOST` / `FITPOD_ANDROID_DEV_DB_NAME` pins are also
checked when present.

After those values are configured, rerun:

```powershell
Set-Location backend
node --env-file-if-exists=.env scripts/cafe-schema-preflight.cjs
```

The successful helper writes a timestamped `cafe-database-preflight-*.json`
report containing verified target metadata, schema and aggregate results only.
