param(
    [switch]$AgreeToLetsEncryptTerms
)

$ErrorActionPreference = 'Stop'
if (-not $AgreeToLetsEncryptTerms) {
    throw 'Review the current Let''s Encrypt Subscriber Agreement before passing -AgreeToLetsEncryptTerms.'
}

$hostname = 'fitpod-auth-test.duckdns.org'
$fitpodDir = Join-Path $env:LOCALAPPDATA 'FitPod'
$lego = Join-Path $fitpodDir 'tools\lego\lego.exe'
$acmeDir = Join-Path $fitpodDir 'acme'
if (-not (Test-Path -LiteralPath $lego -PathType Leaf)) {
    throw 'The portable lego client is missing from the local FitPod tools folder.'
}

$contact = Read-Host 'ACME account email'
if ([string]::IsNullOrWhiteSpace($contact)) { throw 'An ACME account email is required.' }
$token = Read-Host 'Duck DNS token (hidden)' -AsSecureString
if ($token.Length -eq 0) { throw 'A Duck DNS token is required.' }

$previousToken = [Environment]::GetEnvironmentVariable('DUCKDNS_TOKEN', 'Process')
try {
    $env:DUCKDNS_TOKEN = [System.Net.NetworkCredential]::new('', $token).Password
    # Provider errors can include request URLs. Keep raw ACME output off the terminal and disk.
    & $lego run --server 'https://acme-v02.api.letsencrypt.org/directory' --path $acmeDir `
        --email $contact --dns duckdns --domains $hostname --accept-tos `
        --key-type RSA2048 --preferred-chain 'ISRG Root X1' *> $null
    $issuanceStatus = $LASTEXITCODE
} catch {
    throw 'Certificate issuance failed. Check the Duck DNS token, hostname ownership, and ACME connectivity.'
} finally {
    [Environment]::SetEnvironmentVariable('DUCKDNS_TOKEN', $previousToken, 'Process')
    $token.Dispose()
}
if ($issuanceStatus -ne 0) {
    throw 'Certificate issuance failed. Check the Duck DNS token, hostname ownership, and ACME connectivity.'
}

$repo = Join-Path $PSScriptRoot '..\..'
Push-Location -LiteralPath $repo
try {
    node --env-file=backend/.env backend/scripts/start-android-dev.cjs --verify-tunnel-tls
    if ($LASTEXITCODE -ne 0) { throw 'Certificate issuance completed, but the local TLS verification failed.' }
} finally {
    Pop-Location
}
