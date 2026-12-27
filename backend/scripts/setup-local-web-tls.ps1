[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'FitPod\local-https'
$required = @('localhost.pem', 'localhost-key.pem', 'ca.pem')
$generatedCertificateSet = $false
$importFile = $null
. (Join-Path $PSScriptRoot "local-tls-tools.ps1")

try {
    Initialize-LocalOpenSsl
    Protect-TlsDirectory $directory
    $existingFiles = @(Get-ChildItem -LiteralPath $directory -Force)
    $hasAnyRequired = @($required | Where-Object { Test-Path -LiteralPath (Join-Path $directory $_) }).Count -gt 0
    $complete = @($required | Where-Object { Test-Path -LiteralPath (Join-Path $directory $_) -PathType Leaf }).Count -eq $required.Count
    if ($hasAnyRequired -and !$complete) {
        throw 'The TLS directory contains an incomplete certificate set. Inspect and safely archive it before creating a replacement.'
    }
    if ($existingFiles.Count -gt 0 -and !$complete) {
        throw 'The TLS directory contains files but no complete certificate set. Inspect it before changing anything.'
    }

    Push-Location -LiteralPath $directory
    try {
        if (!$complete) {
            $generatedCertificateSet = $true
            @('subjectAltName=DNS:localhost,IP:127.0.0.1', 'extendedKeyUsage=serverAuth', 'basicConstraints=critical,CA:FALSE') |
                Set-Content -LiteralPath 'localhost.ext' -Encoding ascii
            Invoke-LocalOpenSsl -Arguments @('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca-key.tmp', '-out', 'ca.pem', '-subj', '/CN=FitPod Loopback Development CA', '-days', '30', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-addext', 'nameConstraints=critical,permitted;DNS:localhost,permitted;IP:127.0.0.1/255.255.255.255') | Out-Null
            Invoke-LocalOpenSsl -Arguments @('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'localhost-key.pem', '-out', 'localhost.csr', '-subj', '/CN=localhost') | Out-Null
            Invoke-LocalOpenSsl -Arguments @('x509', '-req', '-in', 'localhost.csr', '-CA', 'ca.pem', '-CAkey', 'ca-key.tmp', '-CAcreateserial', '-out', 'localhost.pem', '-days', '29', '-extfile', 'localhost.ext') | Out-Null
        }

        foreach ($file in $required) {
            if (!(Test-Path -LiteralPath (Join-Path $directory $file) -PathType Leaf)) { throw "Required TLS file is missing: $file" }
        }
        try { Invoke-LocalOpenSsl -Arguments @('x509', '-in', 'localhost.pem', '-checkend', '1209600', '-noout') | Out-Null }
        catch { throw 'The localhost certificate expires within 14 days. Do not overwrite it; securely archive the complete TLS directory and rerun this setup to renew.' }
        Invoke-LocalOpenSsl -Arguments @('x509', '-in', 'ca.pem', '-checkend', '1209600', '-noout') | Out-Null
        Invoke-LocalOpenSsl -Arguments @('verify', '-CAfile', 'ca.pem', '-verify_hostname', 'localhost', 'localhost.pem') | Out-Null
        Invoke-LocalOpenSsl -Arguments @('verify', '-CAfile', 'ca.pem', '-verify_ip', '127.0.0.1', 'localhost.pem') | Out-Null
        $certificatePublicKey = (Invoke-LocalOpenSsl -Arguments @('x509', '-in', 'localhost.pem', '-pubkey', '-noout') | Out-String).Trim()
        $privateKeyPublicKey = (Invoke-LocalOpenSsl -Arguments @('pkey', '-in', 'localhost-key.pem', '-pubout') | Out-String).Trim()
        if ($certificatePublicKey -ne $privateKeyPublicKey) { throw 'The localhost certificate does not match its private key.' }
        Assert-LocalTlsKey 'localhost-key.pem'

        $importFile = Join-Path $directory ('ca-import-' + [guid]::NewGuid().ToString('N') + '.cer')
        Invoke-LocalOpenSsl -Arguments @('x509', '-in', 'ca.pem', '-outform', 'DER', '-out', $importFile) | Out-Null
        $localCa = [Security.Cryptography.X509Certificates.X509Certificate2]::new($importFile)
        $rootStore = Get-ChildItem Cert:\CurrentUser\Root
        if (!($rootStore | Where-Object Thumbprint -eq $localCa.Thumbprint)) {
            Import-Certificate -FilePath $importFile -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
        }
        if (!(Get-ChildItem Cert:\CurrentUser\Root | Where-Object Thumbprint -eq $localCa.Thumbprint)) {
            throw 'The FitPod local CA is not present in the current user Trusted Root store.'
        }
        Remove-Item -LiteralPath $importFile -ErrorAction SilentlyContinue
        'Local HTTPS certificate and key are valid, matched, trusted for this Windows account, and not within 14 days of expiry.'
    } finally {
        if ($generatedCertificateSet) {
            foreach ($temporaryFile in @('ca-key.tmp', 'ca.srl', 'localhost.csr', 'localhost.ext')) {
                Remove-Item -LiteralPath (Join-Path $directory $temporaryFile) -ErrorAction SilentlyContinue
            }
        }
        Pop-Location
    }
} finally {
    if ($importFile) { Remove-Item -LiteralPath $importFile -ErrorAction SilentlyContinue }
    [Environment]::SetEnvironmentVariable('OPENSSL_CONF', $previousOpenSslConfig, 'Process')
}
