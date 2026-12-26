$ErrorActionPreference = 'Stop'
$tlsDirectory = Join-Path $env:LOCALAPPDATA 'FitPod\local-https'
$configPath = Join-Path $env:LOCALAPPDATA 'FitPod\development\startup.json'
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
    throw "No USB development profile is registered. Run register-usb-development.ps1 once with the approved bundle path."
}
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
if ($config.selectedProfile -ne 'usb' -or [string]::IsNullOrWhiteSpace($config.bundlePath)) {
    throw 'The local development profile does not select the USB profile.'
}
$file = [IO.Path]::GetFullPath([string]$config.bundlePath)
if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'The selected DPAPI bundle is missing.' }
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
    NODE_ENV = 'development'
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
    $nodemon = Join-Path $PSScriptRoot '..\node_modules\.bin\nodemon.cmd'
    if (-not (Test-Path -LiteralPath $nodemon -PathType Leaf)) { throw 'Backend dependencies are not installed; nodemon is unavailable.' }
    & $nodemon 'src/server.js' '--local-development'
    if ($LASTEXITCODE -ne 0) { throw 'Backend development command failed.' }
} finally {
    foreach ($key in $changed) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
    Remove-Variable bundle, credential -ErrorAction SilentlyContinue
    Pop-Location
}
