$ErrorActionPreference = 'Stop'
Get-Command openssl -ErrorAction Stop | Out-Null
$directory = Join-Path $env:LOCALAPPDATA 'FitPod\local-https'
$required = @('localhost.pem', 'localhost-key.pem', 'ca.pem')
$createCertificate = !(Test-Path -LiteralPath $directory)
$importFile = Join-Path $directory ('ca-import-' + [guid]::NewGuid().ToString('N') + '.cer')

function Invoke-LocalOpenSsl {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & openssl @args 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'OpenSSL could not generate or verify the local certificate.' }
    } finally {
        $ErrorActionPreference = $previousPreference
    }
}

if (!$createCertificate) {
    foreach ($file in $required) {
        if (!(Test-Path -LiteralPath (Join-Path $directory $file) -PathType Leaf)) {
            throw 'The existing local TLS directory is incomplete. Inspect it before replacing any files.'
        }
    }
} else {
    New-Item -ItemType Directory -Path $directory | Out-Null
    $acl = Get-Acl -LiteralPath $directory
    $acl.SetAccessRuleProtection($true, $false)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    Set-Acl -LiteralPath $directory -AclObject $acl
}

Push-Location -LiteralPath $directory
try {
    if ($createCertificate) {
        @('subjectAltName=DNS:localhost,IP:127.0.0.1', 'extendedKeyUsage=serverAuth', 'basicConstraints=critical,CA:FALSE') |
            Set-Content -LiteralPath 'localhost.ext' -Encoding ascii
        Invoke-LocalOpenSsl req -x509 -newkey rsa:2048 -nodes -keyout ca-key.tmp -out ca.pem -subj '/CN=FitPod Loopback Development CA' -days 30 -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' -addext 'nameConstraints=critical,permitted;DNS:localhost,permitted;IP:127.0.0.1/255.255.255.255'
        Invoke-LocalOpenSsl req -new -newkey rsa:2048 -nodes -keyout localhost-key.pem -out localhost.csr -subj '/CN=localhost'
        Invoke-LocalOpenSsl x509 -req -in localhost.csr -CA ca.pem -CAkey ca-key.tmp -CAcreateserial -out localhost.pem -days 29 -extfile localhost.ext
    }
    Invoke-LocalOpenSsl verify -CAfile ca.pem -verify_hostname localhost localhost.pem
    Invoke-LocalOpenSsl verify -CAfile ca.pem -verify_ip 127.0.0.1 localhost.pem
    Invoke-LocalOpenSsl x509 -in ca.pem -outform DER -out $importFile
    Import-Certificate -FilePath $importFile -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
    'FitPod local TLS is trusted for this Windows account. Run npm run dev in backend and web-app.'
} finally {
    Remove-Item -LiteralPath $importFile -ErrorAction SilentlyContinue
    if ($createCertificate) {
        foreach ($file in @('ca-key.tmp', 'ca.srl', 'localhost.csr', 'localhost.ext')) {
            Remove-Item -LiteralPath (Join-Path $directory $file) -ErrorAction SilentlyContinue
        }
    }
    Pop-Location
}
