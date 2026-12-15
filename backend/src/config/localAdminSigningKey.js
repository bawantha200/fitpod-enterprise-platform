const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

function keyFile() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA || !path.isAbsolute(process.env.LOCALAPPDATA)) {
    throw new Error('Provide STAFF_JWT_SIGNING_KEY through an approved development secret source.');
  }
  return path.join(process.env.LOCALAPPDATA, 'FitPod', 'AdminDevelopment', 'staff-signing-key.dpapi');
}

function transformKey(input, operation) {
  // Both operations use DPAPI CurrentUser. Child output is captured and is never logged.
  const command = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$value = [Convert]::FromBase64String([Console]::In.ReadToEnd())
$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
$result = [System.Security.Cryptography.ProtectedData]::${operation}($value, $null, $scope)
[Console]::Write([Convert]::ToBase64String($result))`;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    input: input.toString('base64'), encoding: 'utf8', timeout: 10_000, maxBuffer: 32_768, windowsHide: true,
  });
  if (child.status !== 0 || !child.stdout) throw new Error('Windows could not access the protected local Admin signing key.');
  return Buffer.from(child.stdout, 'base64');
}

function readLocalAdminSigningKey() {
  let protectedKey;
  const file = keyFile();
  try {
    protectedKey = readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('No protected local Admin signing key was found. Run npm run admin:setup-key from backend.');
    throw new Error('Could not read the protected local Admin signing key.');
  }
  const key = transformKey(protectedKey, 'Unprotect');
  if (key.length !== 32) throw new Error('The protected local Admin signing key is invalid.');
  return key.toString('base64url');
}

function provisionLocalAdminSigningKey() {
  const file = keyFile();
  if (existsSync(file)) {
    readLocalAdminSigningKey();
    console.log('Existing protected local Admin signing key retained.');
    return;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  const protectedKey = transformKey(randomBytes(32), 'Protect');
  try {
    writeFileSync(file, protectedKey, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw new Error('Could not save the protected local Admin signing key.');
    readLocalAdminSigningKey();
    console.log('Existing protected local Admin signing key retained.');
    return;
  }
  console.log('Protected local Admin signing key created for this Windows user.');
}

if (require.main === module) {
  try { provisionLocalAdminSigningKey(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { readLocalAdminSigningKey };
