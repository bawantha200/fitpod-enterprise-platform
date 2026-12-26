# M02.6 Android acceptance runbook

Use a trusted private Wi-Fi network, the isolated debug client and only synthetic accounts. No system CA installation. The phone must support arm64-v8a. The LAN certificate is valid only for 192.168.1.36 until 21 January 2027 06:57 UTC. Recheck the laptop address before every session. Stop if it changes or HTTPS fails. Never substitute the normal server or HTTP. Metro alone runs through the loopback USB connection.

## PowerShell from the repository root

```powershell
node qualification/m026/android81.cjs status
node qualification/m026/android81.cjs credentials
```

If stopped, run `node qualification/m026/android81.cjs start` in its own terminal. Wait for READY. In a second terminal use `node qualification/m026/android81.cjs smoke` to verify the three accounts, wallet balances, friends, history and slot responses. The API uses the existing backend routers and only the local database. The original initialized database already has a paid synthetic booking for B and a low balance for C.

**Optional time-sensitive fixtures** — immediately before testing, run `node qualification/m026/android81.cjs seed` once for A's 08:00 tomorrow hold and an invitation from A to B for 15:00 the following day, provided both times are free and inside normal hours. These expire in 10 and 15 minutes respectively. Otherwise use the app to choose free times. Do not retry blindly following a lost response. Check My Bookings and invitations first.

## Android development client

If Metro is stopped, run `node qualification/m026/android81.cjs expo` in another terminal after the API is ready. Wait for the packager. Keep both terminals open. Check `Invoke-RestMethod http://127.0.0.1:8098/status` for packager-status:running. Authenticated traffic goes over Wi-Fi to https://192.168.1.36:5104/api.

Enable Developer options by tapping Build number seven times, turn on USB debugging and authorize this computer over a data cable. Select the physical device. Check for arm64-v8a and ensure reverse port 8098 is free or already mapped to this Metro before continuing.

```powershell
$adb="$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
$serial=Read-Host 'Phone serial'
& $adb -s $serial shell getprop ro.product.cpu.abilist
& $adb -s $serial reverse --list
& $adb -s $serial install -r 'C:\fp81a\android\app\build\outputs\apk\debug\app-debug.apk'
& $adb -s $serial reverse tcp:8098 tcp:8098
& $adb -s $serial shell am start -a android.intent.action.VIEW -d 'exp+customer-mobile://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8098' com.fitpod.customer.m026
```

Keep USB connected. After reconnecting repeat the reverse and launch commands. If prompted in the development client, enter `http://127.0.0.1:8098` for Metro only. Stop on any TLS error. Never use a browser certificate exception. The fixture skips the closed day when selecting seed dates.

**Shutdown** — remove your mapping with `& $adb -s $serial reverse --remove tcp:8098`. Run `node qualification/m026/android81.cjs stop` from a separate terminal. It signals Metro and the API through fixture markers and verifies the instance before pg_ctl. Normal start preserves the database.

**Explicit fresh data only** — stop first. Run `node qualification/m026/android81.cjs reset --new-fixture`, then start in another terminal, then `node qualification/m026/android81.cjs prepare` once to seed the paid B booking and C low balance. This retires the old verified cluster without deleting directories, creates new accounts on start and invalidates previous test sessions. Use credentials again. Never run prepare on the current initialized data. Use a fresh fixture when the scheduled test dates have passed.

## Manual acceptance

1. Connect phone and laptop to the same private Wi-Fi. Confirm API status, correct certificate/IP and Metro USB mapping. No public networks or tunnels.
2. Open only the acceptance development client. Confirm Metro connects to the correct project.
3. Sign in with A using the synthetic email and password. Confirm identity, synthetic balance and two friends.
4. Compare day +1 and +4 relative to initial preparation. Expect 60/90 minutes then added 45 minutes and a 30-minute grid. Day +5 is closed and +6 shortened. The 14-day horizon rolls with Colombo time.
5. Check 06:00–23:00 normal hours, 12:30–13:00 cleaning, unavailable spans, 15-minute then 10-minute buffer. Compare off-peak LKR 1500/hour with 17:00–20:00 LKR 2100/hour.
6. Reserve an open solo time. Return to My Bookings and Continue to Payment. Expect one ID, no duplicate on retry and a decreasing 10-minute hold.
7. Background, resume, force-close and reopen while Metro stays active. Sign back in if needed. Remaining time must follow the original expiry. After expiry no payment should succeed.
8. Pay only with synthetic Wallet. Expect one deduction, confirmation and a displayed access pass. Never attempt door operation. C cannot fund a 60-minute peak booking. Expect no debit on insufficient balance.
9. Check booking-specific cancellation preview. Within 60 minutes of confirmation on a future eligible booking cancel once and check one credit. After the window check ineligibility. B's seeded pass may already be outside the window.
10. Use separate authenticated sessions for A and B, optionally C. For one device sign out and switch accounts before expiry. Invite B, accept the exact share and check automatic settlement, one shared pass and correct balances. For revised shares invite B and C for an off-peak hour, have C decline and the remaining customers reauthorize. Do not authorize any real provider payment.
11. Check cancelled and expired history, including after app restart. Turn Wi-Fi off briefly with USB Metro retained. Restore Wi-Fi, check state before retrying and confirm no duplicate booking, debit or pass.
12. Record device, OS, build, test date, outcomes and redacted errors. Do not share access codes, tokens or credentials. Physical acceptance requires owner evidence.

Only auth login/me/logout, booking, pod list, group booking and wallet reads are in scope. Social login, registration, general profile editing, unrelated home content, real notifications, PayHere, top-ups and physical lock actions are out of scope.
