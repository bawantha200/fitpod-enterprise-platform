# Phase 09.7.1 startup and Android verification

## Repeatable PowerShell workflow

Use the repository root in each terminal. The persistent fixture is already initialized. Do not run Init, replace its DPAPI bundle, delete PID files or use the normal backend for this rehearsal.

```powershell
$demo = '.\backend\scripts\access-demo\demo.ps1'
& $demo Database
& $demo Check
& $demo Evidence
```

Start each long-running command in its own terminal. Wait for the restricted worker and API readiness messages.

```powershell
.\backend\scripts\access-demo\demo.ps1 Worker -Mock
.\backend\scripts\access-demo\demo.ps1 Backend -Mock
.\backend\scripts\access-demo\demo.ps1 Web
.\backend\scripts\access-demo\demo.ps1 Mobile
```

Check both responses for isolated=true. Use https://localhost:5397/login for synthetic accounts only.

```powershell
Invoke-RestMethod https://localhost:5297/api/health
Invoke-RestMethod https://localhost:5397/api/health
Get-NetTCPConnection -State Listen -LocalPort 5298,8197
```

Use StopWorker before Keypad or Exercise. These commands share one encrypted simulated device store. Restart Worker afterwards. Stop Metro with Ctrl+C in its own console. To shut down the isolated services gracefully, run the following in order and wait for each success.

```powershell
& $demo StopApps
& $demo StopDatabase
```

Normal Web runs separately with `npm --prefix web-app run dev` on HTTPS 5173. Its normal API proxy follows the selected team profile (5001 or 5106 unless overridden). Simple LAN Metro uses 8098. The isolated Web process serves the dedicated existing Web build on 5397 and proxies only to 5297. The fixture uses 16597 exclusively. Port 5298 is a writer lock, never an unlock API. Metro on 8197 must bind only to loopback.

## Causes and local changes

- In backend/scripts/access-demo, run.cjs previously treated postmaster.pid existence as proof of availability. demo.ps1 serializes cluster commands with a Windows mutex. cluster.cjs checks PostgreSQL 18 configuration, pg_ctl, readiness, directory, PID liveness, port and loopback. A confirmed dead PID is backed up exclusively. PostgreSQL performs its own final stale-lock arbitration. A restricted Booking connection checks the marker, server identity and start time. Investigate any mismatch without killing the PID. No default PostgreSQL service commands are used.
- runtime.cjs uses one exclusive writer socket. Previously StopWorker returned before the marker poll and worker drain, allowing a restart to collide. An active worker also blocks keypad writers by design. The historical listener cannot be identified retroactively. demo.ps1 now checks process identity and waits for release. shutdown.cjs observes changes from the initial stop generation, so old markers are harmless. The worker performs a restricted first step before reporting readiness.
- evidence.cjs uses the private fixture identity only for a repeatable-read read-only audit. It matches cancelled bookings to mock removal, revocation confirmations, successful payments and linked refunds. Application and worker connections retain their restricted identities.
- Vite defaulted to a missing repository .local-https path. The ignored web-app/.env.development.local sets FITPOD_LOCAL_TLS_CERT, FITPOD_LOCAL_TLS_KEY and FITPOD_LOCAL_TLS_CA to the existing localhost.pem, localhost-key.pem and ca.pem under %LOCALAPPDATA%\FitPod\local-https. No certificate contents are copied. Use backend/scripts/setup-local-web-tls.ps1 for approved renewal and rebuild USB trust if the public CA changes.
- backend/tests/accessStartup.test.js reproduces stale PID recovery only on a disposable fixture. Set FITPOD_STAFF_SESSION_PG_BIN to the installed PostgreSQL 18 bin directory before running it with node --test.

## Secure Android USB

Both existing packages lacked the USB CA resource. Simple LAN restricts cleartext to the approved LAN route and rejected localhost Metro before JavaScript. Leave both apps intact. The separate local Android build copy at <usb-build-root> uses the development-secure profile, FITPOD_ANDROID_DEBUG_CA_FILE pointing only to ca.pem and generated applicationId com.fitpod.customer.dev.usb971. Use the USB-only policy, without Simple LAN or shared LAN flags. Android permits localhost Metro and trusts the public development CA only for 127.0.0.1. The access-demo profile pins https://127.0.0.1:5297/api and separates session keys.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb reverse --list
# Add only mappings absent from the list
& $adb reverse --no-rebind tcp:5297 tcp:5297
& $adb reverse --no-rebind tcp:8197 tcp:8197
# Only after verifying the separate installed package
& $adb shell am start -W -a android.intent.action.VIEW -d 'exp+fitpod://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8197' -p com.fitpod.customer.dev.usb971
```

Remove only these demo mappings after use with `& $adb reverse --remove tcp:5297` and `& $adb reverse --remove tcp:8197`. Do not clear app data, export a session, capture an exposed pass or change the device trust store.

## Physical result and decision

The arm64 debug APK is at <usb-build-root>\android\app\build\outputs\apk\debug\app-debug.apk. The separate USB app passed synthetic owner login (Metro HTTP 200 and session saved), Home, My Bookings and Booking Details. The temporary approved input helper typed only into the verified masked login field using private stdin. The owner session was restored after normal account switches. Helper files were removed from the phone and build copy. Both original packages remained installed.

The owner and paid participant each opened an active group pass and revealed six digits on the phone. The isolated API verified exact equality. The unpaid account could see a booking labelled Paid at booking level but the pass showed Access denied with no reveal. The unrelated account showed an empty list. The direct 403 was checked via API. Owner reveal and conceal worked, including after background and foreground. The paid individual active screen reached Hide and Copy, then returned to View. Cancelled and expired passes were inactive. The active Booking Details inline summary could say Unavailable while Open demo access & history showed Active. Use the dedicated screen for eligibility. This discrepancy needs UI review.

Removing the ADB reverse rule alone did not establish an outage. With the isolated API actually stopped on 5297, reveal showed Unable to verify and withheld the code. Starting Backend -Mock and tapping Refresh restored Active. Normal Metro on 8098 stayed available. The final fixture included the additional active Android group, 11 bookings, 18 successful payments, 11 confirmations, 10 refunds and 69 access events. All six cancellations matched confirmed mock removals and linked full credits. Duplicate payment and refund checks returned zero.

**GO for isolated rehearsal. NO-GO for unconditional Phase 09.8 sign-off.** Manual checks remain for clipboard contents and safe cleanup, natural authentication expiry, transient Preparing, direct Revoked presentation and leading zeros on a supported fixture. Phone copy was not pressed to avoid leaving a code in clipboard history. Six-digit formatting was checked on the group screen. The individual generator excludes leading zeros. Cancellation, refund integrity, keypad and relock evidence came from the isolated API, database and mock tests. The phone showed an existing cancellation. No physical lock or Neon operations were performed.

## Evidence

The USB copy uses a generated Gradle application ID distinct from its Kotlin namespace. For this Windows build the generated React Native default-app-setup/CMakeLists.txt copy needs `set(CMAKE_OBJECT_PATH_MAX 245)` to hash long paths. A smaller cap of 180 left insufficient space even for the hash. Keep this local to the USB build. Do not publish its generated Android directory or debug signing material.

ADB reported both original packages and arm64-v8a. The phone returned HTTP 200 with packager-status running through the USB mapping to 8197. The separate debug APK assembled successfully. The embedded CA matched after PEM whitespace normalization, and the APK contained the USB policy. After explicit approval, adb install -R installed the third package without replacing either existing app. The USB deep link opened MainActivity and the physical phone rendered the FitPod login screen. The optional inspector socket returned 401. This is a debugger response, not a login result.

### Device acceptance checklist

1. Use the separate USB app. Use synthetic accounts only. From the repository root run `& $demo Copy -Account owner` for owner@access.test. Keep the password private and clear the clipboard after login. The other fixture names are paid, unpaid and unrelated with the same email suffix.
2. Check My Bookings, Booking Details and Open demo access & history. Compare the same booking in the isolated Web session. Use an active group for the shared check. Inspect validates the latest group's authorization through the API. Group -Mock creates an additional synthetic booking and debits two synthetic shares, so only use it when a new fixture is needed.
3. Verify a paid individual and group booking. Verify Preparing, Active, Expired, Cancelled and Revoked where the fixture supports them. Check reveal, fixed digit width and leading zeros if present. Hide, navigate away and background the app. Copy only in private and clear the clipboard. Do not save a screenshot with a code.
4. Switch users and check that only the owner and paid participant can see the same shared code. Repeat after a session expires. Test a temporary loss of the dedicated API mapping and restore that mapping only. Verify recovery and that an old account's code never returns.
5. Exercise the simulated keypad only. CancelGroup -Mock changes the active synthetic fixture and issues Wallet credits. Run it only after finishing active checks. Check both shares, denial after revocation, and Evidence again. Do not use a real lock or normal database.

Two concurrent Database commands both succeeded. After the two restart checks below, Chrome verified login, authorized reveal, clipboard adapter and a synthetic checkout. Inspect checked owner and paid participant equality, withheld the pass from the unpaid participant and returned 403 to the unrelated customer. Exercise verified incorrect denial, correct grant and simulated relock. The CancelGroup test in verify.cjs now replays the previously valid code against a private in-memory snapshot after confirmed removal and before expiry. Its first snapshot lacked a save callback. A fresh synthetic test after correction passed, including both Wallet credits and rejection of the revoked code. The checkpoint after those checks contained ten bookings, sixteen successful payments, ten confirmations, ten refunds and 65 events with no duplicate payment pairs or refund links.

On Rojitha at 86413cb, backend regression suites passed 157/157, disposable integration 37/37, disposable startup 1/1, Web 310/310 and Mobile 134/134. Web build and Android JS export passed. These tests cover simulated access and financial regressions without hardware, external settlement or Neon verification.

The first controlled restart preserved 6 bookings, 10 successful payments, 5 refunds, 6 confirmations and 41 events. Three cancelled bookings had matching mock removals and five full credits. Four synthetic logins and the solo booking flow succeeded. Unrelated access returned 403. Repeated cancellation restored the original balance once. The next restart preserved 7 bookings, 11 successful payments, 6 refunds, 7 confirmations and 47 events. No duplicate successful booking/customer pairs or duplicate refund links were found. Direct worker payment update and Booking queue read privileges were false. Duplicate worker rejection and graceful restart passed. Normal Web returned 200 and both isolated health endpoints returned 200 with the isolation flag.
