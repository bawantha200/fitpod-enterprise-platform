# Phase 09.7 • isolated Smart Access rehearsal

## Boundary

Use PowerShell in the repository root as the Windows account
that initialized the demo. This uses the installed PostgreSQL 18 tools, local
localhost certificate and installed project dependencies. Do not export or commit
the contents of %LOCALAPPDATA%\FitPod\access-097. It contains the dedicated
cluster, a separate Windows DPAPI bundle, encrypted simulator state, the last
fixture booking ID and private demonstration evidence. The folder is private
to the initializing identity. The normal development bundle is not imported.

| Service | Loopback port | Purpose |
|---|---:|---|
| PostgreSQL | 16597 | Cluster access-097 only, SCRAM logins |
| Backend | 5297 | HTTPS API |
| Worker | 5298 | Single-writer exclusion only. No command protocol |
| Customer Web | 5397 | HTTPS, same-origin API proxy |
| Metro | 8197 | USB development only, stopped unless requested |

No hardware, live gateway, registration, Google login, top-up or Staff/Admin
routes are enabled on this listener. Use email/password, synthetic Wallet funds
and numeric mock codes. The normal application's routes remain separate.

## Setup and restart

Set this variable in each terminal opened at the repository root.

```powershell
$demo = '.\backend\scripts\access-demo\demo.ps1'
```

First installation only uses `& $demo Init`. The existing rehearsal is already
initialized. A repeated Init checks the marker and skips existing setup. Do not
recreate the folder to repair an error. Never edit its encrypted files. A new
machine requires an approved development CA and its own private initialization.
The booking schema uses the checked-in baseline, group and refund migrations,
hash-checked Booking version rules, immutable synthetic baseline, existing
confirmation triggers, empty retirement cohort and guarded proposals 01–07.
Normal startup never launches a mock worker.

After shutdown start the database, then check it.

```powershell
& $demo Database
& $demo Check
```

Expect versioned Booking readiness, no direct queue read and no worker payment
update. Only start missing services. Run each long-lived command in its own tab.

```powershell
& $demo Backend -Mock
& $demo Worker -Mock
& $demo Web
```

The Web server requires an existing web-app/dist build. If missing, run
`npm.cmd run build` from web-app. The worker honors FITPOD_LOCAL_PAUSE_JOBS.
Use a separate shell without the pause flag for the explicitly isolated worker.
Do not change the regular backend environment.

```powershell
Invoke-RestMethod https://localhost:5297/api/health
Invoke-RestMethod https://localhost:5397/api/health
```

Both should report isolated=true. Do not skip certificate validation. A port
conflict requires inspecting the listener, never terminating an unrelated process.

## Authentication and Web

Open https://localhost:5397/login. Use owner@access.test, paid@access.test,
unpaid@access.test or unrelated@access.test. Each account starts with a synthetic
Rs. 50,000. Use the following only on a private machine with clipboard sync and
history disabled. Paste directly into the matching login field, then clear the
temporary clipboard. This replaces previous clipboard content.

```powershell
& $demo Copy -Account owner
# After pasting
Set-Clipboard -Value ''
```

Change owner to paid, unpaid or unrelated for separate browser profiles.
Passwords are randomly generated during initialization. Do not paste them into
chat or shell commands. Login and session validation use the real customer routes.

1. Open /customer/booking/new. Select a pod, date, available slot and duration.
2. Review and create a hold. Select Wallet and confirm once. Check confirmation
   and My Bookings. Do not start a second payment for a pending hold.
3. Open Booking Details, Open access pass & history. A future booking stays
   concealed. Reveal is available only in the valid window after installation.
4. Enter each digit in order. Copy only synthetic codes on a test device.
   Hide or leave the pass before taking screenshots.
5. Cancel a separate eligible paid booking within its original deadline. Verify
   concealment, Wallet balance and the linked credit. Do not edit the clock.

## Reproducible synthetic scenarios

Run only what you intend. These operations persist local synthetic history.

- `& $demo Group -Mock` creates one short-start shared fixture using the
  restricted writer, synthetic accepted shares and existing group settlement.
  It does not simulate the entire invitation UI. Each payer contributes Rs. 750.
  The unpaid test customer is excluded. A new fixture replaces only the local
  last-ID pointer. It does not delete previous evidence. Wait at least 12 seconds.
- `& $demo Inspect -Mock` logs into four accounts, checks matching owner and
  paid-participant disclosure and denial for unpaid and unrelated customers.
  The fixture expires about one hour after creation. After expiry create a new
  fixture if needed. The application never changes an expired pass.
- `& $demo Verify -Mock` creates a separate individual future booking over HTTPS,
  pays from the synthetic Wallet, checks early denial, cancels twice and compares
  the Wallet balance. It intentionally writes local synthetic financial evidence.
- `& $demo Browser -Mock` uses an active group, an isolated Chrome profile and
  the real login and booking UI. It saves pass-hidden.png before reveal, checks
  the copy handler via a test clipboard adapter and completes one more synthetic
  individual Wallet booking. This is not an OS clipboard test.
- `& $demo CancelGroup -Mock` cancels the current active fixture. It verifies
  both credits, repeated cancellation, owner and participant concealment and
  the encrypted simulator removal time. Leave the worker running for this step.

## Simulated keypad and restart

Only one process owns the mock state. Stop just the isolated worker before
opening the keypad. Wait for the worker terminal to exit.

```powershell
& $demo StopWorker
& $demo Keypad -Mock
```

Enter the booking UUID and use the masked prompt. Test a wrong code, the
correct code, and the same code after confirmed removal. The simulator records
a sanitized observation without naming an entrant. It relocks after eight
seconds or earlier at expiry. No remote unlock API is exposed.

`& $demo Exercise -Mock` uses the current active group instead of a manual
prompt. It compares the authenticated readings, tries incorrect and correct
digits, records events and waits for automatic relock. Start Worker -Mock
again before further bookings or cancellation. If the simulator file is missing,
corrupt or locked, stop and inspect the environment. Never infer revocation from
a missing record. Do not reset operation IDs or manually retry uncertain creates.

For a short independent expiration, cancellation and fault rehearsal run from
backend with the disposable cluster harness, never the persistent data directory.

```powershell
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_TEST_ACCESS_CLIENTS='true'
node --test tests/accessPersistence.test.js tests/accessWorker.postgres.test.js
```

## Android USB — blocked on the current Simple LAN APK

The installed com.fitpod.customer.dev rejected localhost Metro before JavaScript
loaded. Its LanTrustProvider requires HTTP to use the private LAN profile. The
existing APK scan did not find the matching embedded USB CA. Do not switch the
API to LAN HTTP. Obtain a separately approved compatible USB development build
with the current public USB CA and localhost Metro support. Do not uninstall or
replace either current application as part of this guide.

After compatibility and package identity are confirmed, start `& $demo Mobile`
in its own terminal. Verify Metro is bound to 127.0.0.1:8197. Then run

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb reverse --no-rebind tcp:5297 tcp:5297
& $adb reverse --no-rebind tcp:8197 tcp:8197
& $adb shell am start -W -a android.intent.action.VIEW -d 'exp+fitpod://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8197' -p com.fitpod.customer.dev
```

Use only the approved package. The access-demo profile requires
https://127.0.0.1:5297/api, uses a distinct session namespace and checks the
isolated HTTPS response before mounting the app. Stop on any trust failure.
Sign in with a synthetic account. Test restore, My Bookings, Details, access
preparation, reveal against the same Web booking, leading zeros, copy, background,
resume, cancellation, expiration, logout and account switching. Use private
evidence with codes concealed. Remove only forwards created successfully for
this rehearsal and stop the dedicated Metro terminal with Ctrl+C.

```powershell
& $adb reverse --remove tcp:5297
& $adb reverse --remove tcp:8197
```

## Shutdown

```powershell
& $demo StopApps
# Wait for the three isolated application terminals to exit.
& $demo StopDatabase
```

StopApps signals only the rehearsal Web, backend and worker. No other process
is terminated. StopDatabase uses smart shutdown on the dedicated data directory.
If it waits, check for remaining demo connections. Do not force shutdown or
delete any data. For database-owner decisions see phase-09-7-owner-review.md.
