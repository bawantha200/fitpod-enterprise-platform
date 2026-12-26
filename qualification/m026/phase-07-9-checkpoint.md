# Phase 07.9 execution log

## 07.9.0 PASS
Bawantha 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b. git status --short -uall matches README incoming 159 plus all 23 Phase 07 additions and review.cjs (44 modified, 139 untracked, none staged). Reviewed existing evidence including Phase 06 results. git diff --check clean. LF normalized SHA-256 checks against booking_rules and booking_enforcement manifests passed for 01, 02, 03, 04, 05. publicationEnabled false and booking_publication_disabled BEFORE INSERT present. No shared access. Review already stopped per log, process and port checks, no postmaster.pid in fitpod-m02-KaNXrz. No shutdown needed. No new fixtures. Created only this log.

## Starting 07.9.1
Next trace customer fields and add strict request validation and focused tests. Calendar, pricing equivalence, benchmark and broad regressions pending in order. Preserve device and operational blockers in readiness.md and device.md. No Phase 08.

## 07.9.1 PASS
Modified backend/src/modules/booking/routes/bookingRoutes.js and backend/src/modules/booking/routes/groupBookingRoutes.js. Added backend/src/modules/booking/validators/customerFields.js and backend/tests/customerFields.test.js. Checked both clients, group selectedCount and selectedFriendIds, optional stamps, request keys, round and exact authorization amounts. Body and query allowlists use express-validator before coercion, after auth on protected endpoints. Provider notification unchanged.
From backend with synthetic environment prefix in selections.md run node --test tests/customerFields.test.js tests/customerBookingOptions.test.js tests/bookingCreation.test.js tests/groupBooking.test.js tests/twoRoundGroup.test.js tests/bookingPayhere.test.js tests/bookingCancellation.test.js (66/66). From root use first selections.md block without restart argument for node qualification/m026/lifecycle.cjs (1/1 HTTP and disposable enforcement, fixture stopped). No failed test commands.

## Starting 07.9.2
Next inspect per-day calendar response evidence and correct summary only. Preserve approved settings UI.

## 07.9.2 PASS — last completed
Modified web-app/src/admin/features/booking-management/views/components/BookingExtras.jsx. Created web-app/src/admin/features/booking-management/models/changeoverSummary.js, web-app/tests/bookingChangeover.test.js and qualification/m026/mixed-079.png. Week API has first-known settings only. Label potential day variation even for apparently uniform weeks. Compare visible intervals separately, never infer original terms from clipped spans. Day schedule labeled only with supporting data. No reporting contract, booking logic or approved Settings UI change.

From root run `Set-Location web-app; node --test tests/bookingChangeover.test.js tests/bookingManagement.test.js | Select-String 'not ok|^# (tests|pass|fail)'; node_modules/.bin/eslint.cmd tests/bookingChangeover.test.js src/admin/features/booking-management/models/changeoverSummary.js src/admin/features/booking-management/views/components/BookingExtras.jsx; exit $LASTEXITCODE` (14/14, lint clean). Chrome command below passed 320/390/768/1024/1440 with same generic negative-scenario 500 as Phase 07. Screenshot reviewed, mixed spans and correct 08:45–08:55 and 14:00–14:20. Disposable processes finished. No failed or interrupted test commands. git diff --check clean.

```powershell
Set-Location web-app; $env:NODE_ENV='test'; $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:FITPOD_CHROME_BINARY='C:\Program Files\Google\Chrome\Application\chrome.exe'; $env:FITPOD_ADMIN_BROWSER_MODE='browser-v1'; $env:FITPOD_VERIFY_BOOKING_UI='1'; $env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'; $env:FITPOD_LOCAL_PAUSE_JOBS='true'; $source=(Get-Content -Raw ../qualification/m026/visual.mjs).Replace("import.meta.url","new URL('../qualification/m026/visual.mjs',import.meta.url)").Replace("./mixed.png","./mixed-079.png").Replace("../../web-app/tests/adminSession.browser.mjs","./tests/adminSession.browser.mjs"); $source | node --input-type=module 2>&1 | Select-Object -Last 10; exit $LASTEXITCODE
```

### 07.9.5 CONDITIONAL PASS — permitted checks finished
Authentication/Admin 41/41, no skips. No failed or interrupted commands in 07.9.3–5. git diff --check clean. No running qualification commands. Frozen original retained in TEMP. Reports and previous implementation preserved. No migration execution, shared changes, activation, publication, commits or Phase 08.

07.9 implementation complete, full qualification pending. Do not infer full 317, database benchmark or financial settlement replay from overlapping local results. M04 failures and external blockers unchanged. Next action requires owner authorization to execute migration-dependent disposable fixtures. Only then repeat paired PostgreSQL profiling with isolated output paths, then selections.md blocks at lines 5, 13, 34 and 52 for remaining enforcement, restart, timeline, baseline and synthetic PayHere coverage. Keep API and SQL gates closed operationally. Original 07.9.0 checks still apply. Do not run Phase 08.

43/43 Admin reporting and export tests passed (includes 24 disposable Admin PostgreSQL tests). No migration scripts. Command
```powershell
$env:PAYHERE_MERCHANT_ID='fixture'; $env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString(); $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:NODE_ENV='test'; $env:JWT_SECRET=[guid]::NewGuid().ToString(); $env:FITPOD_LOCAL_PAUSE_JOBS='true'; Set-Location backend; $env:FITPOD_PAYHERE_REGRESSION_NEON='0'; $env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'; $env:FITPOD_ADMIN_BOOKING_PG_BIN=$env:FITPOD_STAFF_SESSION_PG_BIN; node --test --test-concurrency=1 tests/adminBooking.test.js tests/adminBookingExport.test.js tests/adminBooking.postgres.test.js 2>&1 | Select-String 'not ok|^# (pass|fail|tests|skipped)|error:'; exit $LASTEXITCODE
```
Auth block from selections.md lines 70–82 running.

Web and Mobile block selections.md lines 97–115 completed. Mobile 86/86, 138 files and 619 references. Web 114/114 including calendar tests. Changed-file lint and build passed (1.20 s). Admin reporting and authentication pending.

### 07.9.4 CONDITIONAL PASS for CPU only
079-1-candidate.json, 079-2-original.json, 079-3-original.json, 079-4-candidate.json under qualification/m026 include median, p95, p99, throughput, errors, event loop, memory, conversions and pricing time. Across all four runs each of eight result sets has identical ordered JSON SHA-256 and conversion count with zero errors. PostgreSQL performance pending separate migration authorization.

| Workload | Original 1 p95 ms | Candidate 1 | Original 2 | Candidate 2 |
|---|---:|---:|---:|---:|
| legacy 10 | 1363.97 | 270.39 | 1510.84 | 323.02 |
| legacy 15 | 1112.7 | 250.44 | 969.91 | 182.9 |
| legacy 30 | 471.48 | 93.44 | 670.69 | 88.8 |
| legacy create quote | 623.74 | 98.93 | 659.54 | 112.78 |
| versioned 10 | 1988.17 | 240.17 | 1445.41 | 271.83 |
| versioned 15 | 931.92 | 156.48 | 1450.01 | 165.7 |
| versioned 30 | 493.07 | 101.94 | 643.21 | 114.37 |
| versioned create quote | 667.12 | 99.72 | 612.18 | 122.68 |

## Starting 07.9.5
180 focused backend already passed. Next run remaining non-migrating Web, Mobile, Admin reporting and auth selections. No shared endpoints.

First pair complete. All eight response fingerprints match. Versioned grid 10 p95 1988.17 → 240.17 ms. Reverse pair in progress. Preflight identified PayHere integration, baseline, timeline PostgreSQL, rules PostgreSQL and enforcement suites that execute migrations. Exclude under latest restriction.

## Safe pause — 07.9.3 NOT STARTED
Next capture untouched working-copy backend/src/modules/booking/services/bookingService.js as the differential reference (HEAD predates these changes). Build backend/tests/bookingPricingEquivalence.test.js before editing pricing. Compare all 11 durations × 10/15/30 grids, rule boundaries and precedence, rounding, Colombo midnight, future and mixed occupancy, solo/group snapshots, allocations, payments and refunds exactly. Run node --test tests/bookingPricingEquivalence.test.js from backend using selections.md synthetic prefix. Require exact equality before retaining any request-local formatter reuse. No pricing changes or equivalence claim yet.

07.9.4 pending. Preserve all original measurements. Run following from root separately before and after candidate with a fresh output directory each time. Compare paired repeats and profile counts. Check instrumentation anchors if source changes. Never overwrite existing JSON.

```powershell
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:M02_LOCAL_PG='1'
$d=New-Item -ItemType Directory -Path ("qualification/bench079-"+[guid]::NewGuid())
Copy-Item qualification/m026/profile.cjs $d.FullName
foreach ($round in 'repeat1','repeat2','sparse') { node "$($d.FullName)/profile.cjs" $round; if ($LASTEXITCODE) {throw $round} }
```

07.9.5 pending. Exact commands in selections.md, fresh root shell per block. Lines 5 and 13 for restart/enforcement and history, 34 and 52 for original regression including Admin PG and synthetic settlement, 70 auth, 84 expanded backend, 97 Mobile/Web/lint/build. Include customerFields.test.js and new equivalence tests alongside backend. Skip demonstrably covered subsets. Reporting just passed. Preserve known M04 failures separately. Android deferred, external blocks unchanged. No Phase 08.

## Starting 07.9.3
Current instruction excludes executing migrations, including disposable migration scripts. Use in-memory pricing and service fixtures only. No prior tasks repeated. Next freeze original working-copy reference and run differential checks.

### Reference established before implementation
Copied current bookingService.js to $env:TEMP/m026-89965fab-original.cjs (LF SHA-256 89965fabd84c68742d33aab8d2d9354c9a78ebae2ac2bf5c89d39a79be248f9c). Added backend/tests/bookingPricingEquivalence.test.js. Original versus frozen copy passed 1/1 with exact output fingerprint c05b6a7ce9b0e1df7f07a7ae06daa6065c5db4c0c0fa06d9b63619435404d5bd now pinned. Includes synthetic future decision snapshot, all lengths/grids, mixed occupancy, weekday/overnight rates, group and solo funding. Next reuse formatter only within each quote then repeat direct comparison.

### 07.9.3 PASS for exact in-memory comparisons
Modified backend/src/modules/booking/services/bookingService.js. Formatter built lazily once per quote. No shared cache or rule, money or occupancy change. Direct comparison passed 1/1, then 180/180 with zero skips after formatting. Script below reruns focused selection including original 173. Refund funding and payment amounts compared via identifyFunding and splitGroupTotal, no actual payment execution.

```powershell
$env:M026_REFERENCE=Join-Path $env:TEMP 'm026-89965fab-original.cjs'; if (!(Select-String -Quiet -Path backend/src/modules/booking/config/bookingRulesPolicy.js -Pattern 'publicationEnabled: false') -or !(Select-String -Quiet -Path backend/migrations/20261222_02_booking_configuration_revisions.sql -Pattern 'CREATE TRIGGER booking_publication_disabled BEFORE INSERT')) {throw 'publication barrier'}; Write-Output 'Both publication guards present'; $env:PAYHERE_MERCHANT_ID='fixture'; $env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString(); $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:NODE_ENV='test'; $env:JWT_SECRET=[guid]::NewGuid().ToString(); $env:FITPOD_LOCAL_PAUSE_JOBS='true'; Set-Location backend; node --test --test-concurrency=1 tests/bookingPricingEquivalence.test.js tests/customerFields.test.js tests/walletPayhere.test.js tests/customerBookingOptions.test.js tests/adminBookingCalendar.test.js tests/adminBookingPricing.test.js tests/bookingAvailability.test.js tests/bookingCreation.test.js tests/bookingDurations.test.js tests/bookingCancellation.test.js tests/bookingLifecycle.test.js tests/paidBookingCancellation.test.js tests/groupBooking.test.js tests/bookingPayhere.test.js tests/twoRoundGroup.test.js tests/groupWallet.test.js tests/bookingHistory.test.js tests/bookingTimeline.test.js tests/adminBookingRules.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped)|  error:|  code:)'; exit $LASTEXITCODE
```

## Starting 07.9.4
Use matched in-memory version of existing workload with original and candidate. Original PostgreSQL benchmark initializes migrations, so do not run earlier bench079 commands under current instruction.

### 07.9.4 preliminary replay running
Added qualification/m026/paired079.cjs. First candidate completed, paired order candidate/original/original/candidate in separate Node processes. Same resolved booking-day inputs, one relevant booking per date, grids, split periods, short day, cleaning, durations and batch sizes as bookingConsumer.benchmark.js. Uses service and repository doubles with an event-loop yield per batch. Includes reservation validation/quote only. Excludes SQL, timeline retrieval, transaction persistence, actual funds and network. Fail-fast assertions. Compare all response digests before interpreting timings. Command for this run (use new output filenames for later runs)
```powershell
$env:M026_REFERENCE=Join-Path $env:TEMP 'm026-89965fab-original.cjs'; $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:NODE_ENV='test'; $i=0; foreach($v in 'candidate','original','original','candidate'){ $i++; $out=node qualification/m026/paired079.cjs $v; if ($LASTEXITCODE){exit 1}; $out | Set-Content -Encoding ascii "$env:TEMP/replay-079-$i-$v.json"; Write-Output "$i $v done" }
```

## Disposable PostgreSQL authorization — 07.9.4 resumed
This section supersedes earlier pauses. Bawantha 1b929983. Both manifests match all 5 normalized hashes. Source barriers closed. Checked benchmark initdb SCRAM random password, localhost, unique cluster name, directory, port, actor and database checks before fixture DDL. No operational connection. Reference raw hash 04DA92784594187D393873497B597BCA5BB6603535A42351D3CFA5464E893793. Use profile.cjs via db079.cjs with unique output names. Compare only within mode and density.

PowerShell prefix for benchmark rounds
```powershell
$env:NODE_ENV='test'; $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:M02_LOCAL_PG='1'; $env:M02_PG_BIN='C:/Program Files/PostgreSQL/18/bin'; $env:FITPOD_LOCAL_PAUSE_JOBS='true';
```
Run node qualification/m026/db079.cjs followed by each not yet passed argument triple in order: sparse candidate 1, sparse original 1, dense original 1, dense candidate 1, sparse original 2, sparse candidate 2, dense candidate 2, dense original 2. SHA comparisons exclude per-run IDs and generation times. Additional readback outside timing.

sparse candidate 1 PASS 18.3 m02_25c6f4b39a4ec51b 127.0.0.1 62614 postgres

sparse original 1 PASS 18.3 m02_de8f6bdb9e822c57 127.0.0.1 54274 postgres

dense original 1 PASS 18.3 m02_e7303d0f80e6a953 127.0.0.1 61345 postgres

dense candidate 1 PASS 18.3 m02_cc9577136700c9b5 127.0.0.1 54434 postgres

First sparse and dense pairs matched all response and persisted hashes and recorded zero errors. Second pairs running in reversed order. Added regress079.cjs wrapper for subsequent enforcement checks with additional two-solo race, debit and refund linkage assertions. Original review files untouched.

sparse original 2 PASS 18.3 m02_9bf4a3aa05067b0b 127.0.0.1 55919 postgres

sparse candidate 2 PASS 18.3 m02_3a9c912cae22a2ae 127.0.0.1 61315 postgres

dense candidate 2 PASS 18.3 m02_688bc48e9464b8b3 127.0.0.1 51954 postgres

dense original 2 PASS 18.3 m02_5a8d318469a01876 127.0.0.1 55513 postgres

### PostgreSQL 07.9.4 completed
All 64 workloads zero errors. All four hashes per workload agree for responses and persisted breakdowns. Fixed pod and duration IDs. Exclude server time and for creates generated booking ID, creation/update/decision and expiry timestamps. Exact means deterministic content. Each creation workload includes 24 measured plus 4 warm-up committed and verified. pg079-{sparse,dense}-{1,2}-{original,candidate}.json includes median/p95/p99, throughput, RSS, heap, loop p99, query counts, cumulative PostgreSQL duration logs and profile. Instrumented four connections on local host. No production SLO inference.

| Workload | Original 1 p95 ms | Candidate 1 | Original 2 | Candidate 2 |
|---|---:|---:|---:|---:|
| sparse legacy 10 | 4444.69 | 625.16 | 6292.19 | 615.17 |
| sparse legacy 15 | 2608.09 | 918.14 | 3628.61 | 534.52 |
| sparse legacy 30 | 1038.94 | 435.84 | 3261.03 | 216.93 |
| sparse legacy create | 2766.72 | 616.45 | 1717.32 | 436.47 |
| sparse versioned 10 | 3360.06 | 914.57 | 2943.45 | 2178.78 |
| sparse versioned 15 | 1701.27 | 757.79 | 2288.86 | 1343 |
| sparse versioned 30 | 1651.9 | 357.84 | 830.35 | 261.13 |
| sparse versioned create | 1515.69 | 645.45 | 2237.79 | 1046.26 |
| dense legacy 10 | 2211.36 | 828.22 | 2004.84 | 2073.6 |
| dense legacy 15 | 717.84 | 461.37 | 1204.22 | 462.13 |
| dense legacy 30 | 290.6 | 140.32 | 363.35 | 187.83 |
| dense legacy create | 1131.29 | 275.7 | 1441.04 | 730.48 |
| dense versioned 10 | 1254.55 | 419.11 | 1110.71 | 689.27 |
| dense versioned 15 | 793.39 | 229.01 | 562.44 | 420.08 |
| dense versioned 30 | 339.25 | 201.37 | 389.41 | 212.46 |
| dense versioned create | 2116.9 | 534.95 | 1350.86 | 471.7 |

## 07.9.5 disposable regression starting
Checked identity before migrations in M02 harnesses and realpath, db, SCRAM and loopback in staffSessionPostgres. Run each selection from root in a fresh shell with this prefix then the next unpassed command.
```powershell
$env:NODE_ENV='test'; $env:DATABASE_URL='postgres://127.0.0.1:1/test'; $env:M02_LOCAL_PG='1'; $env:M02_PG_BIN='C:/Program Files/PostgreSQL/18/bin'; $env:FITPOD_LOCAL_PAUSE_JOBS='true'; $env:FITPOD_PAYHERE_REGRESSION_NEON='0'; $env:FITPOD_STAFF_SESSION_PG_BIN=$env:M02_PG_BIN; $env:FITPOD_CHROME_BINARY='C:\Program Files\Google\Chrome\Application\chrome.exe'; $env:JWT_SECRET=[guid]::NewGuid().ToString(); $env:PAYHERE_MERCHANT_ID='fixture'; $env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString();
node qualification/m026/regress079.cjs history
node qualification/m026/regress079.cjs restart
Set-Location backend; node --test tests/adminBookingRules.postgres.test.js
Set-Location backend; node --test tests/bookingRulesFoundation.test.js
Set-Location backend; node --test tests/bookingTimeline.postgres.test.js
Set-Location backend; node --test tests/payhereSettlement.postgres.test.js
Set-Location backend; node --test tests/bookingBaselinePreflight.test.js
```

node qualification/m026/regress079.cjs history FAILED

node qualification/m026/regress079.cjs restart FAILED

First regression shell prefix malformed. History and restart refused before fixture creation, Admin rules skipped. Stopped runner and fixed environment prefix above. Retrying all seven.

node qualification/m026/regress079.cjs history PASS # 18.3 m02_655706d095ce0e54 127.0.0.1 59606 postgres # Concurrent solo one creation and one conflict # pass 1 # fail 0 # skipped 0

node qualification/m026/regress079.cjs restart PASS # 18.3 m02_fd857885cb185a34 127.0.0.1 57007 postgres # Chrome hold seconds 358 -> 356 # Verified solo and group wallet debits and original payment refund credit # HTTP issued, recovered, settled, replayed and refunded # pass 1 # fail 0 # skipped 0

Set-Location backend; node --test tests/adminBookingRules.postgres.test.js PASS # 18.3 m02_accf447753634313 127.0.0.1 51288 postgres # pass 1 # fail 0 # skipped 0

Set-Location backend; node --test tests/bookingRulesFoundation.test.js PASS # 18.3 m02_8076ffdf65a86756 127.0.0.1 62095 postgres # 18.3 m02_8076ffdf65a86756 127.0.0.1 62095 fresh # 18.3 m02_8076ffdf65a86756 127.0.0.1 62095 upgrade # pass 3 # fail 0 # skipped 0

Set-Location backend; node --test tests/bookingTimeline.postgres.test.js PASS # 18.3 m02_e15a2012d9ce6ba4 127.0.0.1 50775 postgres # pass 1 # fail 0 # skipped 0

Set-Location backend; node --test tests/payhereSettlement.postgres.test.js PASS # pass 9 # fail 0 # skipped 0

Set-Location backend; node --test tests/bookingBaselinePreflight.test.js PASS # pass 1 # fail 0 # skipped 0

### Final 07.9 local verdict — CONDITIONAL PASS
All seven remaining selections passed with zero skips after correcting the shell prefix. Prior non-DB evidence retained. All owned clusters stopped, no active FitPod fixture postgres processes. Earlier stopped review directories retained. All five hashes rechecked, both publication gates closed, git diff --check clean.

Database throughput = 1000*n/ms. Versioned sparse 10-minute availability (44 measured per run, 484 client queries each), original → optimized.
| Pair | Median ms | p99 ms | req/s | Loop p99 ms | RSS end MB | Cumulative PG logged ms |
|---|---|---|---|---|---|---|
| 1 | 1648.71 → 459.85 | 3628.01 → 975.72 | 1.40 → 5.45 | 3066 → 543 | 374 → 120 | 689 → 2063 |
| 2 | 1345.71 → 1096.71 | 3700.84 → 2457.20 | 1.65 → 2.26 | 2414 → 1471 | 321 → 126 | 163 → 740 |

31/32 p95 comparisons improved. Dense legacy 10 pair 2 increased 2004.84 → 2073.60 (+3.4%). SQL time variability, versioned versus legacy differences and substantial loop stalls remain performance review items. No production capacity claim. No additional implementation. No remaining authorized 07.9 executions. Stop pending owner review. Android, guarded Neon, roles, A12, baseline, group discrepancy, M03 pending records, M04 Café, M06 and public content remain external gates. Phase 08 unauthorized.
