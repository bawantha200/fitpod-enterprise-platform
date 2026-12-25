$ErrorActionPreference = 'Stop'
$tlsDirectory = Join-Path $env:LOCALAPPDATA 'FitPod\local-https'
$file = Read-Host 'Path to the approved runtime CLIXML bundle'
$bundle = Import-Clixml -LiteralPath $file
$keys = 'DATABASE_URL', 'FITPOD_BOOKING_DATABASE_URL', 'FITPOD_BOOKING_PUBLISHER_DATABASE_URL'
foreach ($key in $keys) {
    if ($bundle[$key] -isnot [System.Security.SecureString] -or $bundle[$key].Length -eq 0) {
        throw "Missing protected credential for $key"
    }
}

$settings = @{
    PORT = '5105'
    FITPOD_LOCAL_ADMIN = 'true'
    FITPOD_LOCAL_API_TLS_PORT = '5106'
    FITPOD_LOCAL_MOBILE_TLS_HOST = '127.0.0.1'
    FITPOD_LOCAL_MOBILE_TLS_CERT = Join-Path $tlsDirectory 'localhost.pem'
    FITPOD_LOCAL_MOBILE_TLS_KEY = Join-Path $tlsDirectory 'localhost-key.pem'
    PAYHERE_SANDBOX = 'true'
    DOTENV_OVERRIDE = 'false'
    DOTENV_CONFIG_OVERRIDE = 'false'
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
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($key in $keys) {
        $credential = [Net.NetworkCredential]::new('', $bundle[$key])
        [Environment]::SetEnvironmentVariable($key, $credential.Password, 'Process')
    }
    foreach ($key in $settings.Keys) {
        [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
    }
    npm.cmd run dev
    if ($LASTEXITCODE -ne 0) { throw 'Backend development command failed.' }
} finally {
    foreach ($key in $changed) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
    Remove-Variable bundle, credential -ErrorAction SilentlyContinue
    Pop-Location
}
