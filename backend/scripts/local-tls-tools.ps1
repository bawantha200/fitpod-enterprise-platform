$opensslCommand = Get-Command openssl -All -ErrorAction Stop |
    Where-Object { $_.CommandType -eq 'Application' } |
    Select-Object -First 1
if (!$opensslCommand) { throw 'An installed OpenSSL executable was not found on PATH.' }
$openssl = $opensslCommand.Source
$opensslDirectory = Split-Path -Parent $openssl
$configurationCandidates = @(
    (Join-Path (Split-Path -Parent $opensslDirectory) 'etc\ssl\openssl.cnf'),
    (Join-Path (Split-Path -Parent $opensslDirectory) 'ssl\openssl.cnf'),
    (Join-Path $opensslDirectory 'openssl.cnf')
) | Select-Object -Unique
$previousOpenSslConfig = [Environment]::GetEnvironmentVariable('OPENSSL_CONF', 'Process')
$openSslConfig = $null

function Invoke-LocalOpenSsl {
    param([Parameter(Mandatory)][string[]]$Arguments)
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = & $openssl @Arguments 2>&1
        if ($LASTEXITCODE -ne 0) { throw 'OpenSSL could not complete a local certificate operation.' }
        return $output
    } finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Initialize-LocalOpenSsl {
    $inheritedConfigInvalid = $previousOpenSslConfig -and
        !(Test-Path -LiteralPath $previousOpenSslConfig -PathType Leaf)
    foreach ($candidate in $configurationCandidates) {
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        [Environment]::SetEnvironmentVariable('OPENSSL_CONF', $candidate, 'Process')
        try {
            Invoke-LocalOpenSsl -Arguments @('list', '-providers') | Out-Null
            $openSslConfig = $candidate
            break
        } catch {
            continue
        }
    }
    if (!$openSslConfig) { throw 'Could not find a working OpenSSL configuration next to the selected OpenSSL executable.' }
    if ($inheritedConfigInvalid) { Write-Output 'Ignoring an invalid process OPENSSL_CONF; using the verified configuration beside OpenSSL.' }
}

function Protect-TlsDirectory([string]$directory) {
    if (!(Test-Path -LiteralPath $directory -PathType Container)) {
        New-Item -ItemType Directory -Path $directory | Out-Null
    }
    $existingFiles = @(Get-ChildItem -LiteralPath $directory -Force)
    if ((Get-Item -LiteralPath $directory -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Use a dedicated local TLS directory.'
    }
    foreach ($file in $existingFiles) {
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'TLS files must be stored directly in the protected directory.'
        }
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $sid = $identity.Value
    if ($existingFiles.Count -eq 0) {
        # A fresh/empty folder needs only a protected DACL. No SACL privileges are used.
        & icacls.exe $directory /inheritance:r /grant:r "*$sid`:(OI)(CI)F" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not apply the current-user-only TLS directory permissions.' }
    }
    $directoryAcl = Get-Acl -LiteralPath $directory
    if (!$directoryAcl.AreAccessRulesProtected) { throw 'TLS directory permissions still inherit from the parent directory.' }
    $currentUserFullControl = $false
    foreach ($rule in $directoryAcl.Access) {
        if ($rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $sid -and
            $rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and
            ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl) {
            $currentUserFullControl = $true
        }
        if ($rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and
            $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -ne $sid) {
            throw 'The TLS directory grants access to another identity. Review its DACL before generating or using private keys.'
        }
    }
    if (!$currentUserFullControl) { throw 'The current Windows user does not have full control of the TLS directory.' }
}

function Assert-LocalTlsKey([string]$keyFile) {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $keyAcl = Get-Acl -LiteralPath $keyFile
    $keyUserFullControl = $false
    foreach ($rule in $keyAcl.Access) {
        $ruleSid = $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
        if ($ruleSid -eq $sid -and $rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and
            ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl) {
            $keyUserFullControl = $true
        }
        if ($rule.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and $ruleSid -ne $sid) {
            throw 'The local private key is accessible to another identity. Review its DACL before use.'
        }
    }
    if (!$keyUserFullControl) { throw 'The current Windows user does not have full control of the local private key.' }
}
