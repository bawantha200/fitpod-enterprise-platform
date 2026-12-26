# Isolated Android verification

## Read-only booking screen

Use an authorized USB debugging device with the existing FitPod development client. On Windows, run from the repository root in two fresh PowerShell terminals. No environment file edits. Do not select a device with a real customer session for synthetic tests. Do not overwrite an installed app or clear its data. If no compatible development client is present, obtain separate device-owner installation approval.

```powershell
Set-Location customer-mobile
$env:EXPO_NO_DOTENV='1'
$env:EXPO_NO_TELEMETRY='1'
$env:EXPO_OFFLINE='1'
$env:FITPOD_ISOLATED_ENTRY='booking06'
$env:EXPO_PUBLIC_API_URL='http://127.0.0.1:1/api'
node node_modules/expo/bin/cli start --dev-client --localhost --port 8098 --max-workers 1
```

```powershell
$adb="$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
$serial=Read-Host 'Authorized isolated device serial'
& $adb -s $serial shell pm path com.fitpod.customer
& $adb -s $serial reverse --list
```

Continue only with an authorized, online device and unused port mapping. Confirm Metro identifies the bookingOptionsEntry bundle. The test-only adapter rejects writes and uses a fixed studio, a 45-minute duration, a 30-minute grid, a 10-minute changeover and a today-only calendar. Do not enter credentials in this screen.

```powershell
& $adb -s $serial reverse tcp:8098 tcp:8098
& $adb -s $serial shell am start -a android.intent.action.VIEW -d 'exp+customer-mobile://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8098' com.fitpod.customer
```

Check calendar arrows, disabled dates, 08:00/10:00/10:30 starts, 45-minute end, 10-minute cleaning, accessibility and touch with enlarged text and rotation. Record version, frame stalls and redacted screenshots. Stop Metro with Ctrl+C. Remove only this test’s mapping using `& $adb -s $serial reverse --remove tcp:8098`.

## 08.1.2 Physical acceptance — PENDING

**Full customer startup is blocked.** No verified command in this checkout starts a persistent, password-authenticated M02.6 customer HTTPS LAN server with a disposable local database. No service was started. The USB read-only procedure above is runnable separately after approval and covers display only.

| Existing entry from repository root | Scope and limitation |
|---|---|
| `node qualification/m026/review.cjs` then `node qualification/m026/review.cjs stop` | One launcher creates disposable PostgreSQL, fixture schema, synthetic baseline and Admin account with loopback HTTPS. Admin-only. No Customer login or booking API. Do not run for this test. |
| `node qualification/m026/lifecycle.cjs` under the selections.md fixture environment | Automated loopback child with signed test tokens and teardown. No persistent mobile login. |
| `backend/scripts/start-android-dev.cjs` | HTTPS LAN mode requires FITPOD_ANDROID_DEV_BIND_HOST, FITPOD_ANDROID_DEV_TLS_CERT_FILE and FITPOD_ANDROID_DEV_TLS_KEY_FILE. Its TLS path calls android-dev-test-database.cjs requiring isolated Neon. runTwoRoundSandbox.js also uses Neon. Neither is an authorized local alternative. |

The current local web certificate covers localhost and 127.0.0.1 only. No Android LAN listener overrides found in the checked backend environment. Customer .env has no active API URL override. src/config/api.js otherwise derives HTTP port 5000 from Metro. Never rely on that fallback. Do not run normal development against synthetic scenarios.

**Required separate approval.** Prepare a test-only persistent launcher reusing the disposable PostgreSQL 18 safeguards, customer login and M02 routes, synthetic-only wallet settlement and the existing private-interface TLS listener pattern. Require verified matching LAN certificate and device trust before startup. If unavailable, stop for a separately approved transport decision. Keep database loopback-only, verify unique directory, marker, port, database, login and restricted writer before fixture DDL and after reconnect. Keep operational gates closed. Exercise dated decisions only through isolated fixture mechanisms. Disable provider egress, notifications and production workers. Provide an explicit test dispatcher for group processing. Supply exact verified start/stop commands, fixture identity and trusted API URL before handing off. No generic DATABASE_URL override or bypass of Neon checks.

Seed three active synthetic customers (organizer and two accepted friends) with unique test credentials delivered privately, sufficient synthetic wallet balances, available three-person pod, price rules and dated 45/60/90-minute options. Include a retired duration in history, finite and today-only horizons, a closed day, cleaning, special hours, known deadlines, and paid bookings inside and outside cancellation rights. Use a separate device/profile for the invitee.

### Expo LAN command after verified backend handoff only

Use a clean PowerShell terminal from repository root. Confirm same private Wi-Fi, no client isolation, compatible installed development client, free 8098, matching API certificate and verified read-only fixture identity from the phone. Never accept certificate warnings. The prompt takes a private IPv4 address only, matching the approved isolated listener on 5001. Stop if another service owns it.

```powershell
Set-Location customer-mobile
if ($env:FITPOD_ISOLATED_ENTRY) { throw 'Use a clean terminal' }
$ip = [ipaddress]::Parse((Read-Host 'Verified isolated LAN IPv4'))
if ($ip.IPAddressToString -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { throw 'Private IPv4 required' }
$env:EXPO_NO_DOTENV='1'
$env:EXPO_NO_TELEMETRY='1'
$env:EXPO_PUBLIC_API_URL="https://$($ip.IPAddressToString):5001/api"
node node_modules/expo/bin/cli start --dev-client --lan --port 8098 --max-workers 1
```

Scan the LAN QR with the development client. Verify fixture-only API traffic before entering synthetic credentials. Stop on unexpected endpoints, accounts or provider prompts.

| Manual check | Expected evidence |
|---|---|
| 1 Login and session | Correct synthetic identity restores. Revocation requires login. |
| 2–4 Duration, horizon, slots | Ordered active options change by date. Disabled dates, cleaning, closure and price match fixture. Stale selection requires refresh. |
| 5–7 Solo, Continue to Payment, countdown | One hold, same booking ID and original expiry. Countdown decreases. |
| 8–9 Background, resume, force-close and reopen | No reset or duplicate. Expired hold stays expired. |
| 10 Group | Accept and decline, reauthorize revised shares. Shared deadline, one debit per payer and one shared pass. |
| 11–13 Details, cancellation, history | Paid status, pass, booking-specific rights, one refund on replay, historical duration preserved. |
| 14 Network | Interrupt before and after confirmation, reconnect and recover authoritative state without duplicate debit or booking. |

Record device, OS, build, fixture marker, redacted timestamps and outcomes per row. No tokens or passcodes. Sign out, Ctrl+C Metro, close the process-scoped shell, use the approved launcher shutdown and verify its ports and cluster stopped. Retain evidence. Owner signoff required.
