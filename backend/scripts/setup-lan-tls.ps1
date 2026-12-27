[CmdletBinding()]
param([string]$Address)

$ErrorActionPreference = 'Stop'
if ($env:NODE_ENV -eq 'production') { throw 'LAN certificates require development mode.' }
$directory = Join-Path $env:LOCALAPPDATA 'FitPod\lan-https'
. (Join-Path $PSScriptRoot 'local-tls-tools.ps1')

try {
    Initialize-LocalOpenSsl
    Protect-TlsDirectory $directory
    Push-Location -LiteralPath $directory
    try {
        $hasCa = Test-Path -LiteralPath 'ca.pem' -PathType Leaf
        $hasKey = Test-Path -LiteralPath 'ca-key.pem' -PathType Leaf
        if (!$hasCa -and !$hasKey -and !$Address -and !(Get-ChildItem -Force)) {
            $id = [guid]::NewGuid().ToString('N')
            $constraints = 'nameConstraints=critical,permitted;IP:10.0.0.0/255.0.0.0,permitted;IP:172.16.0.0/255.240.0.0,permitted;IP:192.168.0.0/255.255.0.0,excluded;DNS:.'
            Invoke-LocalOpenSsl @('req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-days', '365',
                '-subj', "/CN=FitPod LAN Development CA $id", '-keyout', 'ca-key.pem', '-out', 'ca.pem',
                '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
                '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-addext', $constraints) | Out-Null
        } elseif (!$hasCa -or !$hasKey) {
            throw 'Run setup-lan-tls.ps1 once and have the public CA approved for the shared APK. Review partial files before retrying.'
        }
        Assert-LocalTlsKey 'ca-key.pem'
        Invoke-LocalOpenSsl @('x509', '-in', 'ca.pem', '-checkend', '172800', '-noout') | Out-Null
        $subject = Invoke-LocalOpenSsl @('x509', '-in', 'ca.pem', '-subject', '-noout', '-nameopt', 'RFC2253')
        if ($subject -notmatch '^subject=CN=FitPod LAN Development CA [a-f0-9]{32}$') {
            throw 'Expected a dedicated FitPod LAN CA.'
        }
        if (!$Address) {
            Invoke-LocalOpenSsl @('x509', '-in', 'ca.pem', '-noout', '-fingerprint', '-sha256')
            Write-Output 'Submit only ca.pem and its fingerprint for approval.'
            return
        }
        if ($Address -notmatch '^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)' -or
            $Address -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or [Net.IPAddress]::Parse($Address).ToString() -ne $Address) {
            throw 'A canonical private IPv4 address is required.'
        }
        if ((Test-Path 'server.pem') -and (Test-Path 'server-key.pem')) {
            Assert-LocalTlsKey 'server-key.pem'
            try {
                Invoke-LocalOpenSsl @('x509', '-in', 'server.pem', '-checkend', '43200', '-noout') | Out-Null
                Invoke-LocalOpenSsl @('verify', '-CAfile', 'ca.pem', '-purpose', 'sslserver', '-verify_ip', $Address, 'server.pem') | Out-Null
                return
            } catch {
                Write-Output 'Renewing the LAN server certificate for the current address.'
            }
        }
        $id = [guid]::NewGuid().ToString('N')
        try {
            @("subjectAltName=IP:$Address", 'extendedKeyUsage=serverAuth',
                'keyUsage=critical,digitalSignature,keyEncipherment', 'basicConstraints=critical,CA:FALSE') |
                Set-Content -LiteralPath "$id.ext" -Encoding ascii
            Invoke-LocalOpenSsl @('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=FitPod LAN Server',
                '-keyout', "$id.key", '-out', "$id.csr") | Out-Null
            Invoke-LocalOpenSsl @('x509', '-req', '-in', "$id.csr", '-CA', 'ca.pem', '-CAkey', 'ca-key.pem',
                '-set_serial', "0x$id", '-out', "$id.pem", '-days', '2', '-extfile', "$id.ext") | Out-Null
            Invoke-LocalOpenSsl @('verify', '-CAfile', 'ca.pem', '-purpose', 'sslserver', '-verify_ip', $Address, "$id.pem") | Out-Null
            Assert-LocalTlsKey "$id.key"
            Move-Item -LiteralPath "$id.key" -Destination 'server-key.pem' -Force
            Move-Item -LiteralPath "$id.pem" -Destination 'server.pem' -Force
        } finally {
            foreach ($file in @("$id.ext", "$id.key", "$id.csr", "$id.pem")) {
                Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue
            }
        }
    } finally {
        Pop-Location
    }
} finally {
    [Environment]::SetEnvironmentVariable('OPENSSL_CONF', $previousOpenSslConfig, 'Process')
}
