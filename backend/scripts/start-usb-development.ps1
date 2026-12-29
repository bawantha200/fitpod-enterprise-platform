param([string]$LanHost, [switch]$SimpleLan, [switch]$SandboxCallbacks)

$ErrorActionPreference = 'Stop'
if ($env:NODE_ENV -eq 'production') { throw 'Local profiles require development mode.' }
$tlsDirectory = Join-Path $env:LOCALAPPDATA 'FitPod\local-https'
$configPath = Join-Path $env:LOCALAPPDATA 'FitPod\development\startup.json'
if ($env:FITPOD_LOCAL_PROFILE_FILE) { $configPath = $env:FITPOD_LOCAL_PROFILE_FILE }
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
    throw "No USB development profile is registered. Run register-usb-development.ps1 once with the approved bundle path."
}
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
if ($config.selectedProfile -notin 'usb','lan','lan-secure' -or [string]::IsNullOrWhiteSpace($config.bundlePath)) {
    throw 'Register an approved local development bundle first.'
}
$file = [IO.Path]::GetFullPath([string]$config.bundlePath)
if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'The selected DPAPI bundle is missing.' }
$bundle = Import-Clixml -LiteralPath $file
$keys = 'DATABASE_URL', 'FITPOD_BOOKING_DATABASE_URL', 'FITPOD_BOOKING_PUBLISHER_DATABASE_URL'
if ($bundle.Contains('FITPOD_CAFE_DATABASE_URL')) { $keys += 'FITPOD_CAFE_DATABASE_URL' }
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
$serverArgs = @('src/server.js', '--local-development')
if ($SimpleLan) {
    if (!$LanHost) { throw 'Simple LAN requires an active private IPv4 address.' }
    $settings.FITPOD_SIMPLE_LAN_HOST = $LanHost
    $settings.FITPOD_LOCAL_MOBILE_TLS_HOST = ''
    $settings.FITPOD_LOCAL_MOBILE_TLS_CERT = ''
    $settings.FITPOD_LOCAL_MOBILE_TLS_KEY = ''
    $settings.FITPOD_ANDROID_AUTH_EVIDENCE = 'false'
    $serverArgs += '--fitpod-simple-lan'
} elseif ($LanHost) {
    & (Join-Path $PSScriptRoot 'setup-lan-tls.ps1') -Address $LanHost
    $lanDirectory = Join-Path $env:LOCALAPPDATA 'FitPod\lan-https'
    $settings.FITPOD_LOCAL_MOBILE_TLS_HOST = $LanHost
    $settings.FITPOD_LOCAL_MOBILE_TLS_CERT = Join-Path $lanDirectory 'server.pem'
    $settings.FITPOD_LOCAL_MOBILE_TLS_KEY = Join-Path $lanDirectory 'server-key.pem'
    $serverArgs += '--fitpod-lan'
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
    if ($SandboxCallbacks) {
        & node scripts/sandbox-callback-intake.cjs --settle
        if ($LASTEXITCODE -ne 0) { throw 'Sandbox callback listener failed.' }
        return
    }
    $nodemon = Join-Path $PSScriptRoot '..\node_modules\.bin\nodemon.cmd'
    if (-not (Test-Path -LiteralPath $nodemon -PathType Leaf)) { throw 'Backend dependencies are not installed; nodemon is unavailable.' }
    & $nodemon @serverArgs
    if ($LASTEXITCODE -ne 0) { throw 'Backend development command failed.' }
} finally {
    foreach ($key in $changed) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
    Remove-Variable bundle, credential -ErrorAction SilentlyContinue
    Pop-Location
}
