# Restricted local development database

Normal development uses stable, owner-approved credentials for the pinned shared development database. The existing backend accepts the three URLs directly and runs its startup isolation checks before listening. Use `fitpod_shared_runtime` for `DATABASE_URL`, `fitpod_booking_v4` for `FITPOD_BOOKING_DATABASE_URL`, and `fitpod_booking_publisher` for `FITPOD_BOOKING_PUBLISHER_DATABASE_URL`. Use the approved direct endpoint for all three. Request URLs with `sslmode=verify-full&channel_binding=require` and no additional query options. The booking and publisher pools enforce the pinned host, role names, verified TLS and channel binding. The shared pool verifies TLS and is included in the startup branch and privilege checks.

`FITPOD_LOCAL_SHARED_ACCEPTANCE=true` is reserved for temporary qualification. That launcher replaces all three URLs with its own DPAPI credentials and enables background jobs. The normal launcher below explicitly selects the direct URL configuration and pauses jobs. It leaves the active `.env`, the qualification credentials, and the separate Staff portal credential in place. Keep the existing Staff RBAC settings and trusted local HTTPS setup. The reviewed branch is `br-green-sunset-ao1gag58`. Retain the branch settings and database publication guard. A different host or branch requires separate review because the booking pools pin the current target.

## One-time Windows setup

Ask the owner or DBA for three valid URLs through the approved secret-sharing channel. Use Windows PowerShell under your regular developer account on the machine that will run FitPod. Enter each complete URL at its masked prompt. PowerShell encrypts the secure strings with Windows DPAPI for that user and machine. Store the bundle outside the repository. Each setup or rotation creates a new file.

```powershell
$directory = Join-Path $env:LOCALAPPDATA 'FitPod\development'
New-Item -Path $directory -ItemType Directory -Force | Out-Null
$bundle = @{
    DATABASE_URL = Read-Host 'Shared runtime URL' -AsSecureString
    FITPOD_BOOKING_DATABASE_URL = Read-Host 'Booking runtime URL' -AsSecureString
    FITPOD_BOOKING_PUBLISHER_DATABASE_URL = Read-Host 'Publisher URL' -AsSecureString
}
$file = Join-Path $directory ("runtime-{0}.clixml" -f [guid]::NewGuid())
$bundle | Export-Clixml -LiteralPath $file -NoClobber
Remove-Variable bundle
$file
```

## Normal startup

Register the approved bundle once; the path is stored only in the user-local `%LOCALAPPDATA%\FitPod\development\startup.json` profile. The file contains no credentials and the launcher never scans for or selects the newest bundle. From the repository root:

```powershell
.\backend\scripts\register-usb-development.ps1 -BundlePath 'C:\approved\runtime.clixml'
```

After that, use `npm run dev` from `backend`, `npm run dev` from `web-app`, and `npm start` from `customer-mobile`. The USB backend launcher loads the explicitly registered DPAPI bundle for its process, pauses jobs, selects sandbox payments, disables temporary qualification mode, binds Customer HTTPS to `127.0.0.1:5105`, and binds privileged HTTPS to `127.0.0.1:5106`. It calls nodemon directly and never calls npm recursively. The localhost certificate must cover localhost and 127.0.0.1 and match its key in `%LOCALAPPDATA%\FitPod\local-https`. The web proxy and mobile wrapper read the same selected USB profile without exposing credentials. Network changes can still interrupt Neon and provider connectivity.

### Backend and web

```powershell
Set-Location .\backend
npm run dev
```

Wait for backend startup. In the web terminal run:

```powershell
Set-Location .\web-app
npm run dev
```

Use https://localhost:5173 for Customer Web, Admin and Staff. The verified web proxy targets 127.0.0.1:5106. The USB listener on 127.0.0.1:5105 allows Customer operations only. Keep its route list and isolated tests current when adding Customer APIs.

### One-time Android debug setup after separate build and installation approval

Use the approved public development CA only. The Expo plugin writes into the ignored Android debug source set on prebuild. Review existing native edits before prebuild. Use the normal approved development signing configuration. In a dedicated terminal:

```powershell
Set-Location .\customer-mobile
$env:FITPOD_ANDROID_DEBUG_CA_FILE = Join-Path $env:LOCALAPPDATA 'FitPod\local-https\ca.pem'
$env:EXPO_PUBLIC_API_URL = 'https://127.0.0.1:5105/api'
& .\node_modules\.bin\expo.cmd prebuild --platform android --no-install
if ($LASTEXITCODE -ne 0) { throw 'Android prebuild failed' }
& .\node_modules\.bin\expo.cmd run:android --variant debug --no-bundler --device
```

Rebuild the debug client when the trusted CA changes. Renewing a matching leaf under the same CA only requires restarting the local TLS services. No phone-wide CA installation is needed.

### USB and Metro

Enable USB debugging and authorize the computer. Reapply the two mappings after reconnecting. Confirm that existing mappings belong to this project before reusing them. Keep the privileged listener off USB.

```powershell
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
& $adb devices -l
$serial = Read-Host 'Authorized USB device serial'
& $adb -s $serial reverse --list
& $adb -s $serial reverse --no-rebind tcp:5105 tcp:5105
& $adb -s $serial reverse --no-rebind tcp:8098 tcp:8098
& $adb -s $serial reverse --list
```

Start Metro from a separate terminal. Expo can advertise a numeric IP for localhost, so explicitly advertise the hostname that the debug policy permits for HTTP.

```powershell
Set-Location .\customer-mobile
npm start
```

Open the debug client using http://localhost:8098 for Metro. Customer API requests use verified HTTPS on 127.0.0.1. After approval, check Customer sign-in, web Admin and Staff access, and Inventory before and after a network switch. Confirm both API ports stay on loopback:

```powershell
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 5105,5106,5173,8098 } |
    Select-Object LocalAddress,LocalPort,OwningProcess
```

## Rotation

Before the approved validity window ends, coordinate with the DBA and other users of the three logins. Request the replacement URLs privately and create a new bundle. Stop the backend, select the new bundle and restart using the same launcher. Repeat the smoke check. Source changes and application rebuilds are unnecessary. A password change for a PostgreSQL role can invalidate the previous bundle for fresh connections, so agree on a cutover window and recovery procedure with the DBA. Handle retirement of old bundles according to the approved credential policy.
