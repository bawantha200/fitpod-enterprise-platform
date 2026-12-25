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

From the repository root, use a dedicated backend PowerShell terminal. Select the bundle created above. Dotenv preserves the process values supplied here. Keep the existing local HTTPS and Staff settings in the backend environment. If using a custom HTTPS API port such as 5106, use the same `FITPOD_LOCAL_API_TLS_PORT` in both the backend and Vite configurations. The default is 5001.

```powershell
$file = Read-Host 'Path to the approved runtime CLIXML bundle'
$bundle = Import-Clixml -LiteralPath $file
$keys = 'DATABASE_URL', 'FITPOD_BOOKING_DATABASE_URL', 'FITPOD_BOOKING_PUBLISHER_DATABASE_URL'
foreach ($key in $keys) {
    if ($bundle[$key] -isnot [System.Security.SecureString] -or $bundle[$key].Length -eq 0) {
        throw "Missing protected credential for $key"
    }
}

$settings = @{
    FITPOD_LOCAL_SHARED_ACCEPTANCE = 'false'
    FITPOD_LOCAL_PAUSE_JOBS = 'true'
    DATABASE_NEON_BRANCH_ID = 'br-green-sunset-ao1gag58'
    FITPOD_BOOKING_PUBLICATION_BRANCH = 'br-green-sunset-ao1gag58'
}
$previous = @{}
$changed = $keys + @($settings.Keys)
foreach ($key in $changed) {
    $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
}
Push-Location -LiteralPath .\backend
try {
    foreach ($key in $keys) {
        $credential = [Net.NetworkCredential]::new('', $bundle[$key])
        [Environment]::SetEnvironmentVariable($key, $credential.Password, 'Process')
    }
    foreach ($key in $settings.Keys) {
        [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
    }
    npm.cmd run dev
} finally {
    foreach ($key in $changed) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
    Remove-Variable bundle, credential -ErrorAction SilentlyContinue
    Pop-Location
}
```

For a manual smoke check after authorization, confirm that the new backend reaches its listening message, then run this from another terminal using the actual public HTTP port (5000 by default):

```powershell
(Invoke-RestMethod 'http://127.0.0.1:5000/api/health' -ErrorAction Stop).success
```

Expect `True`. Startup checks cover restricted booking and publisher connectivity, identity and isolation, including the publication guard. Health checks the shared database connection. If Staff is enabled, verify signed-out access through the existing HTTPS Staff UI and expect an authentication prompt. Keep the smoke check to reads.

## Rotation

Before the approved validity window ends, coordinate with the DBA and other users of the three logins. Request the replacement URLs privately and create a new bundle. Stop the backend, select the new bundle and restart using the same launcher. Repeat the smoke check. Source changes and application rebuilds are unnecessary. A password change for a PostgreSQL role can invalidate the previous bundle for fresh connections, so agree on a cutover window and recovery procedure with the DBA. Handle retirement of old bundles according to the approved credential policy.
