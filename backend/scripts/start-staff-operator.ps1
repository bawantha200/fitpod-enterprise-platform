param(
    [Parameter(Mandatory)]
    [ValidateSet('Backend', 'Frontend')]
    [string]$Component,
    [switch]$StaffEnabled,
    [switch]$PauseJobs
)

$ErrorActionPreference = 'Stop'
$env:FITPOD_LOCAL_ADMIN = 'true'

if ($Component -eq 'Backend') {
    $appDirectory = Join-Path $PSScriptRoot '..'
    $env:FITPOD_LOCAL_STAFF_OPERATOR = ([string][bool]$StaffEnabled).ToLowerInvariant()
    if ($PauseJobs) { $env:FITPOD_LOCAL_PAUSE_JOBS = 'true' }
} else {
    $appDirectory = Join-Path $PSScriptRoot '..\..\web-app'
}

Push-Location -LiteralPath $appDirectory
try {
    & npm.cmd run dev
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
