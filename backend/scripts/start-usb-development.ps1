param([string]$LanHost, [switch]$SimpleLan, [switch]$SandboxCallbacks)

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    if ($SandboxCallbacks) {
        & node scripts/sandbox-callback-intake.cjs --settle
    } elseif ($SimpleLan) {
        & node scripts/start-development.cjs --lan
    } elseif ($LanHost) {
        $env:FITPOD_LAN_INTERFACE = (Get-NetIPAddress -IPAddress $LanHost -AddressFamily IPv4 -ErrorAction Stop).InterfaceAlias
        & node scripts/start-development.cjs --lan-secure
    } else {
        & node scripts/start-development.cjs --usb
    }
    if ($LASTEXITCODE -ne 0) { throw 'Backend development command failed.' }
} finally {
    Pop-Location
}
