# Guarded Neon qualification — BLOCKED

Separate written owner authorization required before branch creation, credentials, schema changes or execution. No Neon run in Phase 07. Use a disposable, isolated, sanitized test-only Neon database with no shared customers, balances, notification destinations, jobs or provider access. Have the DBA record approved project, primary and test branch IDs, endpoint identities, database, owner, expiry and recovery checkpoint independently. Reject aliases to primary including pooled variants. Use a clean test checkout with owner-managed secrets. Never display URLs. No production credentials for fixture DML.

Run the existing backend/tests/inspectTestDatabase.js gate before the suites. testDatabaseSafety.js reads backend/.env directly. Operations must supply DATABASE_URL for separation, DATABASE_NEON_BRANCH_ID, TEST_DATABASE_URL with isolated credentials and sslmode=verify-full, and TEST_DATABASE_NEON_BRANCH_ID. Require verified TLS, distinct Neon host, matching connected database and neon branch setting, and every required schema check. Reject uncertain identity on reconnect. Validate schema versions and legacy mode with publication locked. Require a fresh synthetic seed including eligible users, profiles, friendships, available pods, durations, hours, prices and funded test wallets. Review every public-table reference. Disable external delivery and live payment traffic. Never use a production clone containing real financial rows.

Run serially from backend using node --test on each named file under tests. Preserve per-suite gates, timeouts and teardown. Log only safe IDs and counts.

| File | Scope and risk | Required controls |
|---|---|---|
| bookingConcurrency.integration.test.js | Concurrent inserts and expiry on ordinary test tables. Can affect unrelated pending rows. | Test-only seed, scoped read and DML including removal of owned breakdowns, bookings and pods by recorded IDs. Compare all other rows. |
| groupBooking.integration.test.js | Group creation, participants, locking and deadlines | Allow isolated schema creation and ownership of generated objects only. Check search path and drop only the recorded owned schema. |
| groupWallet.integration.test.js | Balance mutations, mock payments and TRUNCATE of bookings, payments and wallet_transactions | Confirm each relation resolves to the generated schema and no fallback to public is possible before permitting the run. Verify ledger totals then owned schema cleanup. |
| twoRoundGroup.integration.test.js | twoRoundSandbox, invitation, authorization, settlement and eligibility changes | Isolated DDL and DML, synthetic funds and unique identities. Verify no duplicate charges or pass, then owned schema cleanup. |
| paidBookingCancellation.integration.test.js | Same sandbox, cancellation rights and refunds | Assert one synthetic refund and unchanged unrelated balances. Verify owned schema cleanup. |

No superuser, primary writes, runtime owner membership or permission to drop foreign objects. Derive exact temporary grants from each fixture and approved migration prerequisites. Stop on incompatible grants, unexpected schema resolution, mismatched branch, missing teardown or timeouts. Quarantine the disposable target for DBA review. Compare pre/post objects, counts, balance sums, payment IDs and open sessions. Revoke test access and retire only under separate operator authority. Require test transcripts and cleanup signoff before closing the gate.

## 08.1.4 Execution card for a separately approved 08.2

**Not run.** Obtain written project owner and DBA approval naming the disposable project, branch ID, direct endpoint, database, synthetic-only seed, test role, five files below, execution window, monitoring and cleanup owner. Include explicit permission for temporary schemas, fixture DDL including the December 6–11 workflow/refund scripts inside generated schemas, test-only public pod/booking/breakdown writes, scoped TRUNCATE and owned-schema DROP CASCADE. Require M03 synthetic-ledger isolation signoff. Branch provisioning, template changes, shared migrations and provider access are separate decisions. No standing authorization.

Preflight in a dedicated checkout. The DBA must independently attest target IDs, distinct primary and test endpoints and credentials, network restrictions allowing only the approved test endpoint and no outbound provider access. The four identity variables above belong to the isolated checkout's backend/.env because testDatabaseSafety.js parses that file directly. Do not edit ordinary credentials. The shell DATABASE_URL below is deliberately inert for default imports. It cannot override the file-based branch guard. The test connection uses the guarded URL, direct endpoint normalization, TLS validation, channel binding enabled, read-only database and branch checks and required public columns. Require verify-full. Preserve all guards. Never print secrets or send them in chat.

Verify three active synthetic customer profiles linked to CUSTOMER users, active 60-minute duration, open priced slots tomorrow in Colombo, no conflicting exceptions, public friendship, wallet, payment, transaction, participant and pass templates, and no real records. Confirm fixture migration compatibility and no public fallback for writable objects. Check isolated lock activity, recovery point and zero unexpected sessions. Check customer-mobile dependencies for twoRoundGroup render assertions. Sandbox passwords and JWT keys are generated internally. Do not supply live signing or merchant keys.

Run interactively from repository root in a fresh PowerShell shell, **only after authorization**. Inspect preflight output and verify all conditions before the next block.

```powershell
Set-Location backend
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
node tests/inspectTestDatabase.js
if ($LASTEXITCODE) { throw 'Identity or schema preflight failed' }
```

Run one line at a time. Require pass with no skips and verified cleanup after each before proceeding.

```powershell
node --test --test-concurrency=1 tests/bookingConcurrency.integration.test.js
node --test --test-concurrency=1 tests/groupBooking.integration.test.js
node --test --test-concurrency=1 tests/groupWallet.integration.test.js
node --test --test-concurrency=1 tests/twoRoundGroup.integration.test.js
node --test --test-concurrency=1 tests/paidBookingCancellation.integration.test.js
```

Stop on nonzero exit, skips, identity change, public schema fallback, unexpected customer data, real traffic, ledger mismatch, stale locks, timeout or incomplete teardown. Validate fitpod_stage2_it_ pod IDs and dependent records removed, group_booking_test_, group_wallet_test_ and group_rounds_test_ schemas absent relative to inventory, no leaked sessions and reconciled public counts and balances. The two-round restart attaches only to the owned schema. Never run wildcard cleanup. Escalate residuals with sanitized evidence.

## 08.2A restricted role and legacy fixtures

This card supersedes the earlier public fixture write and REFERENCES requirements. Use the dedicated checkout with the remediated tests. Owner confirms the inherited development data is synthetic. Preserve it. No new branch, shared migrations, public table DML, reseed, publication or provider access. Keep jobs off and outbound traffic restricted to the approved test endpoint. Owner and DBA must approve role changes first. Obtain separate suite, temporary DDL, scoped TRUNCATE, owned-schema teardown and M03 approval before any integration command.

Match fitpod-m026-qualification in the Neon console to br-dark-waterfall-aos7ndjd, database fitpod_db and the direct host below. Confirm separation from primary and use only the branch operator credential. Use a fresh PowerShell at the qualification checkout root. No credentials on command lines. Use the installed PostgreSQL 18 psql, a trusted root bundle and direct TLS. Stop on any error, identity or TLS discrepancy. Never relax verification.

```powershell
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
$roleSql = (Resolve-Path 'qualification/m026/role-082a.sql').Path
$target = 'host=ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech port=5432 dbname=fitpod_db sslmode=verify-full sslrootcert=system channel_binding=require connect_timeout=10'
function Invoke-FitPodQualificationRole {
    param([ValidateSet('create','verify','cleanup')][string]$Action)
    $login = if ($Action -eq 'verify') { 'fitpod_m026_it' } else { 'neondb_owner' }
    $extra = @()
    if ($Action -eq 'cleanup') {
        $recorded = Read-Host 'Recorded qualification role OID'
        if ($recorded -notmatch '^[0-9]+$') { throw 'Invalid role OID' }
        $extra = @('-v',"role_oid=$recorded")
    }
    & $psql -X -W -d $target -U $login -v ON_ERROR_STOP=1 -v "action=$Action" @extra -f $roleSql
    if ($LASTEXITCODE) { throw 'Stop and investigate the role operation' }
}
```

After role approval only, run these separately. Creation prompts for the existing isolated operator password, then a fresh random qualification password twice. Use a password manager. Record the returned role_oid and expiry after COMMIT. The four-hour validity limits password login, not existing sessions. Do not reuse a stale role.

```powershell
Invoke-FitPodQualificationRole create
```

```powershell
Invoke-FitPodQualificationRole verify
```

Verification uses the new login. Confirm the same OID, connection limit 6 and expiry. The role can create schemas in fitpod_db and read the required synthetic templates. No public DML, public schema CREATE or membership. Stop if inherited privileges fail the gate. Never grant additional owner privileges to make a test pass.

Only in the isolated checkout, set TEST_DATABASE_URL in backend/.env using that login and URL-encoded password on the pinned direct endpoint with sslmode=verify-full. Preserve the existing separation reference and both branch IDs. Never print the URL or change normal development credentials. In the same PowerShell run the following after changing the login.

```powershell
Set-Location backend
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
node tests/inspectTestDatabase.js
if ($LASTEXITCODE) { throw 'Stop on failed identity or schema gate' }
```

Verify branch, TLS, tables and tomorrow's priced slots. Capture inherited counts, pending booking, payment IDs, wallet totals, schemas and sessions before execution. After separate suite approval only, use the five exact node --test lines in section 08.1.4 individually. Require zero failures and skips. Stop on first discrepancy, including unexpected locks, missing teardown or changed inherited data. Verify each newly generated group_booking_test_, group_wallet_test_ or group_rounds_test_ schema is gone and compare inventory after each suite. The concurrency suite now uses group_booking_test_. No wildcard cleanup. Quarantine leftovers for review.

After all test clients exit and cleanup is authorized, remove the isolated test URL from the dedicated checkout, then use the same PowerShell function and recorded OID. Require removed = t and COMMIT. This transaction refuses active sessions and owned schemas/relations. Unexpected dependencies block DROP ROLE. Never use DROP OWNED or terminate unrelated sessions.

```powershell
Invoke-FitPodQualificationRole cleanup
```

These tests exercise legacy booking behavior with copied settings and generated tables. They do not prove public-table concurrency, production identity enforcement under the migrated writer, versioned configuration selection, decision snapshots, confirmation triggers or publication readiness. Migrated Neon coverage requires separate approval and a dedicated migrated qualification plan.

## 08.2A owner exception for the five legacy suites

The owner approved neondb_owner on fitpod-m026-qualification only. This supersedes restricted-role provisioning and cleanup for these five files. Skip role-082a.sql entirely. Never change the normal credentials. No equivalent exception exists for production, other suites or migrated writer enforcement.

Use a fresh PowerShell at the repository root with the existing isolated test credentials. Independently match the direct endpoint ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech, branch br-dark-waterfall-aos7ndjd and database fitpod_db in Neon. Require the synthetic-only inventory, no unrelated sessions or external delivery, M03 ledger signoff and the approved execution window and teardown authority. Record starting schema names, inherited pending booking, public counts, payment IDs and wallet totals. The login remains technically privileged. Do not run arbitrary SQL or other test files in this shell.

```powershell
Set-Location backend
if ($env:PGOPTIONS) { throw 'Use a clean shell without PGOPTIONS' }
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
$env:FITPOD_M026_LEGACY_OWNER_BRANCH='br-dark-waterfall-aos7ndjd'
node tests/inspectTestDatabase.js
if ($LASTEXITCODE) { throw 'Stop at the identity or schema gate' }
```

Confirm verified TLS, endpoint separation and no missing schema. Run each command individually. Stop at the first failure, skip, timeout, identity change or inventory difference. Each suite can create and drop its generated schema. The two-round and refund suites replay Dec 6–11 scripts only in their generated schemas. Wallet TRUNCATE is explicitly schema-qualified. No standalone migrations.

```powershell
node --test --test-concurrency=1 tests/bookingConcurrency.integration.test.js
node --test --test-concurrency=1 tests/groupBooking.integration.test.js
node --test --test-concurrency=1 tests/groupWallet.integration.test.js
node --test --test-concurrency=1 tests/twoRoundGroup.integration.test.js
node --test --test-concurrency=1 tests/paidBookingCancellation.integration.test.js
```

After each, verify no new group_booking_test_, group_wallet_test_ or group_rounds_test_ schemas, sessions or locks remain and the inherited inventory is unchanged. Quarantine any leftovers. No wildcard cleanup, public DML or role cleanup. On completion or any stop, remove the exception and close the dedicated shell.

```powershell
Remove-Item Env:FITPOD_M026_LEGACY_OWNER_BRANCH -ErrorAction SilentlyContinue
```

## Migrated Neon qualification preparation

The owner exception ended with the five legacy suites. Its local cleanup and the temporary encryption key cleanup still need owner confirmation. Do not use the role provisioning card above for the migrated observer. No permission to connect, apply DDL, activate a writer or insert a baseline is implied by this document.

### Gate 1 — authorize a read-only snapshot

Request a recorded project owner, DBA and M03 decision covering only a time-limited synthetic read on fitpod-m026-qualification, br-dark-waterfall-aos7ndjd, fitpod_db. Independently verify the direct endpoint in the console, separation from the primary, synthetic-only inventory including the ten original fingerprints, a recoverable point and restore procedure, no external jobs, provider traffic or other clients, and a named cleanup operator. Require documented closure of both legacy exceptions, approval of the candidate shared deadline and an existing dedicated read-only observer. Stop for separate permission if a role must be provisioned.

Use backend/.env only in an isolated qualification checkout with the existing four database safety fields. The test URL must use the approved observer on the direct endpoint, standard port, sslmode=verify-full and channel_binding=require only. No owner or runtime credentials. The observer needs schema usage and SELECT on the source, workflow, pass, payment and refund tables, plus revisions and mode-function access after migration. A database owner, inherited memberships, public table write grants, issuer execution, CREATE privileges, RLS-filtered evidence, stale schemas or conflicting sessions fail the gate. No permanent changes to developer credentials. Keep the evidence file outside Git, separate from connection credentials.

The evidence file is a JSON object. Use real operator-verified approval references, never placeholders. The adapter checks fields and live database conditions. It cannot authenticate signatures or prove a restore took place. Independently verify those records before invoking it.

| Fields | Required value |
|---|---|
| scope, stage | synthetic-read-only and legacy for preflight, additive for post-migration |
| branch, database | br-dark-waterfall-aos7ndjd and fitpod_db |
| endpoint | ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech |
| role, from, until | Named observer and ISO UTC authorization window |
| owner, dba, m03, execution | Four approval references |
| recovery, inventoryReview, networkIsolation, restrictedAccess | Recovery proof, inventory signoff, egress isolation and permission evidence |
| legacyExceptionRemoved, temporaryKeyRemoved | Owner cleanup confirmations |
| sharedMinutes, groupDeadlineReview | Approved integer 5–30 and review reference for the single shared deadline |
| additive stage only | migrationApproval, a12Review, baselineReview references and the exact inventory and baseline SHA-256 strings captured by the approved legacy observation |

Run from repo root in a clean PowerShell after approval. The observer is the only Neon command in this card. Never record URLs, passwords or evidence file contents in output.

```powershell
Set-Location backend
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
$env:M026_NEON_REVIEW_FILE=(Resolve-Path -LiteralPath (Read-Host 'Approved external evidence JSON path') -ErrorAction Stop).Path
try {
  node --test --test-concurrency=1 tests/bookingMigratedNeon.integration.test.js
  if ($LASTEXITCODE) { throw 'Stop and reconcile before proceeding' }
} finally {
  Remove-Item Env:M026_NEON_REVIEW_FILE -ErrorAction SilentlyContinue
}
```

Only the TAP label "approved Neon M02.6 read-only evidence" identifies live observation. Without the file the same command runs offline refusal checks. Each live observation verifies the actual session in a read-only repeatable-read transaction and rolls it back. Retain the aggregate diagnostic securely and independently recheck sessions, locks, generated schemas and all original fingerprints after disconnect. The new 24-table digest uses stable PostgreSQL JSONB projections and excludes only seven migration-added columns. It supplements the original ten checks. Keep PostgreSQL version and time formatting consistent between observations.

### Gate 2 — historical reconciliation and candidate baseline

**Single-owner exception, 24 December 2026.** The owner and DBA authorized one immediate synthetic baseline on br-dark-waterfall-aos7ndjd, fitpod_db, direct ep-damp-dawn-ao6lvqmh only. Shared, production and every other branch still require independent dual review. No reviewer receipt is claimed. Use only installSyntheticNow with process-only M026_SYNTHETIC_OWNER_NOW equal to this branch ID after confirming recovery br-dark-cherry-aowac3nk, drained sessions, bound TLS and a restricted runtime. Pin the original package, post-expiry inventory, 18 fingerprints and baseline digest. Replace only the proposed time with the database clock under lock. Record the actual instant. Keep publication blocked and verify the restored guard, inventory and cohort before runtime activation. Never rerun following an uncertain commit.

The same person can miss a configuration error or misuse owner access. Digest pinning, isolation, a preserved recovery copy, single-use transaction constraints and rollback-only scenarios limit exposure but cannot provide independent judgment. This exception expires on installation and grants no shared release rights.

Use the existing booking_rules_preflight.sql results at a recorded snapshot and again after drain. Confirm Dec 6–11 workflow, participant accepted_at, refund and wallet CREDIT prerequisites exist in public. Legacy sandbox replay is insufficient proof. Stop if prerequisites are missing or if the branch is partially migrated. No automatic repairs.

For every affected booking retain a protected worksheet with booking ID, original evidence source, customer and participant authorizations, original duration, end and occupied-until, hold expiry, original group protocol and deadlines, payment state, earliest valid pass creation anchor, issued cancellation entitlement, refund and transaction IDs, discrepancy, owner and resolution. Include pending callbacks, expired-but-pending holds, missing workflows, cancelled records with financial activity, future confirmations and completed sessions whose cleaning may overlap. Reconcile repeated charges, passes and refunds by booking and customer. Never derive old buffers or cancellation rights from current policy, default 60 minutes or payment time. Reconcile before and after ID sets, include unknown history explicitly and require deterministic dry-run and idempotency proof for any separate transition. The adapter flags all pending, confirmed and completed rows conservatively. It cannot certify a row-level disposition. If flagged, stop for evidence review and a separately approved transition or evidence-bound assessment. Never purge records to pass.

The candidate uses actual Asia/Colombo settings, all seven active-hours lists, duration UUIDs/minutes/order/activity, recurring cleaning and dated exceptions. A missing exception reason becomes an empty string. Review inactive rows and exceptions separately. Confirm the approved shared timer independently of legacy two-stage timing. Verify 60 minutes and unlimited horizon as proposed new defaults only. Compare live legacy options, cleaning, exceptions, pricing and midnight boundaries with the candidate. Require dual review of the digest, source, activation instant and a repeat no-drift snapshot. The in-memory revision uses a synthetic ID and observation time only for resolver validation. It never writes a baseline.

### Gate 3 — separately authorized additive migration

Only after Gates 1–2, get separate owner/DBA/M03 change authority naming the exact five files, restore point, window, isolated operator and recovery owner. Recheck both checksum manifests and the final drained inventory immediately before change. Apply the approved files individually in 01 foundation, 02 revisions, 03 decision, 04 writer, 05 confirmation order using the existing operator process. Each owns its transaction. Stop at the first failure. Preserve evidence and use only approved recovery, never replay partial DDL blindly.

Use a fresh additive approval and repeat the observer command. Expect unchanged inventory and candidate digests, defaults 1/60/unlimited, null legacy decision columns, no revisions, publication policy false, enabled SQL insert blocker, 19 named protections, restricted SECURITY DEFINER issuer, version gate false, and no unexplained commitments. No operational baseline insertion or trigger changes. Additive success does not approve deployment.

### Gate 4 — restricted runtime, separate future authorization

An absent runtime role is reported as not-provisioned. Catalog-only means a subset of ACL checks passed. Neither qualifies the writer. Require DBA-reviewed per-operation grants and no object ownership, role elevation, direct booking inserts, snapshot edits or legacy-writer access. When separately authorized, use a genuine isolated fitpod_booking_v4 TLS session, never SET ROLE as identity evidence. Reuse bookingEnforcement, bookingTimeline and adminBookingRules scenario assertions in a separately reviewed runtime harness. Do not point their initdb launchers at Neon. Require documented baseline/transition approval and isolated enforcement authorization before any version-mode work. Keep operational publication closed.

Verify issuer-only creation, invalid or stale revision denial, effective-date selection, immutable deadlines and confirmation, cross-pod concurrency, group settlement, cancellation and refund idempotency, Admin read/preview and rejected publication. Use synthetic funds exclusively. Reconcile client sessions, locks, fingerprints, ledger and pass counts after each. No real providers, doors or background workers. Runtime execution and signoff remain pending.

## Phase 08.3A Option B only

The project owner approved a separate conditional exception for neondb_owner for one legacy-state read-only preflight on the pinned disposable target. The earlier legacy suite switch is forbidden. No owner exception applies to additive inspection, migrations, runtime, publication, or any other suite. The normal restricted observer path remains unchanged for subsequent stages.

The external draft at %LOCALAPPDATA%\FitPod\m026-083a-review.json contains only owner evidence and target metadata. Keep reviewComplete false until the owner and operator have independently verified every Gate 1 item. For this scope ownerException replaces restrictedAccess. Require restoreProof in addition to recovery. Record real references for DBA and M03 authorization, execution scope and UTC window, inventory, isolation, cleanup confirmations and the candidate single deadline. No credentials in the file. Missing evidence blocks connection. This checklist cannot validate the authenticity of approvals.

After review only, use the existing Gate 1 clean PowerShell procedure with this external file and a separate process-only M026_PHASE_083A_READ_ONLY variable equal to br-dark-waterfall-aos7ndjd. Unset both review variables in finally and close the dedicated shell. Do not reuse the owner exception for any later step. Stop if TLS, SCRAM-SHA-256-PLUS, session identity, isolation or SQL fingerprints cannot be verified. Recheck inventory, sessions and locks after disconnect.

Residual risk remains because the login retains elevated privileges including ownership and RLS bypass. A different client, compromised process or leaked credential can bypass application controls. These controls restrict the reviewed adapter, without changing server permissions. Use a trusted checkout, no concurrent operators and egress isolation. The adapter accepts only pinned preflight SQL, fixed local transaction settings, identity and catalog checks, followed by rollback. No grant, schema or data changes authorized.
