param(
    [Parameter(Mandatory = $true)]
    [string]$BundlePath
)

$ErrorActionPreference = 'Stop'
$resolvedBundle = [IO.Path]::GetFullPath($BundlePath)
if (-not (Test-Path -LiteralPath $resolvedBundle -PathType Leaf)) { throw 'The approved DPAPI bundle path does not exist.' }
$bundle = Import-Clixml -LiteralPath $resolvedBundle
$keys = 'DATABASE_URL', 'FITPOD_BOOKING_DATABASE_URL', 'FITPOD_BOOKING_PUBLISHER_DATABASE_URL'
if ($bundle.Contains('FITPOD_CAFE_DATABASE_URL')) { $keys += 'FITPOD_CAFE_DATABASE_URL' }
foreach ($key in $keys) {
    if ($bundle[$key] -isnot [System.Security.SecureString] -or $bundle[$key].Length -eq 0) {
        throw "The approved bundle is missing protected credential $key."
    }
}

$directory = Join-Path $env:LOCALAPPDATA 'FitPod\development'
New-Item -Path $directory -ItemType Directory -Force | Out-Null
$configPath = Join-Path $directory 'startup.json'
$config = @{ version = 1; selectedProfile = 'usb'; bundlePath = $resolvedBundle } | ConvertTo-Json
[IO.File]::WriteAllText($configPath, $config, [Text.UTF8Encoding]::new($false))
Write-Output "USB development profile registered in $configPath"
