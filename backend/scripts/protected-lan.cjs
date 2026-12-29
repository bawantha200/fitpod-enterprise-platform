'use strict';

const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const roles = {
  DATABASE_URL: 'fitpod_shared_runtime',
  FITPOD_BOOKING_DATABASE_URL: 'fitpod_booking_v4',
  FITPOD_BOOKING_PUBLISHER_DATABASE_URL: 'fitpod_booking_publisher',
  FITPOD_CAFE_DATABASE_URL: 'fitpod_cafe_runtime',
};

function protectedLan(profile, env = process.env, platform = process.platform) {
  if (profile.usb) return false;
  const required = profile.selectedProfile === 'protected-lan';
  if (required && (platform !== 'win32' || !env.LOCALAPPDATA)) {
    throw new Error('Protected LAN requires a Windows local profile.');
  }
  if (platform !== 'win32') return false;
  let names = [];
  if (env.LOCALAPPDATA) {
    try {
      names = readdirSync(join(env.LOCALAPPDATA, 'FitPod', 'development'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const bundles = names.filter(name => /^runtime-.*\.clixml$/i.test(name));
  if (!required && !bundles.length && !names.some(name => /^start-lan-development\.ps1$/i.test(name))) return false;
  if (bundles.length !== 1 || !/^runtime-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.clixml$/i.test(bundles[0])) {
    throw new Error('Expected one protected LAN bundle.');
  }
  return true;
}

// Run in the backend only. Nodemon and its watchers never receive the secrets.
// Match the manual launcher before URL normalization, including encoded passwords.
function validEndpoint(value, role) {
  if (typeof value !== 'string') return false;
  const match = /^postgres(?:ql)?:\/\/([a-z0-9_]+):((?:[A-Za-z0-9._~!$&'()*+,;=:-]|%[\da-fA-F]{2})+)@ep-misty-wind-aop7ebup\.c-2\.ap-southeast-1\.aws\.neon\.tech(?::5432)?\/fitpod_db\?(?:sslmode=verify-full&channel_binding=require|channel_binding=require&sslmode=verify-full)$/.exec(value);
  if (!match || match[1] !== role) return false;
  try { return !/[\x00-\x1f\x7f]/.test(decodeURIComponent(match[2])); }
  catch { return false; }
}

function loadLan() {
  if (process.platform !== 'win32' || process.env.NODE_ENV === 'production' ||
      !process.argv.includes('--local-development')) throw new Error('Local development only.');
  const command = String.raw`
    $ErrorActionPreference = 'Stop'
    if (![Console]::IsOutputRedirected) { exit 1 }
    $folder = Join-Path $env:LOCALAPPDATA 'FitPod\development'
    $files = @(Get-ChildItem -LiteralPath $folder -Force -Filter 'runtime-*.clixml')
    if ($files.Count -ne 1 -or $files[0].PSIsContainer -or
        ($files[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $files[0].Name -notmatch '^runtime-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.clixml$') { exit 1 }
    $bundle = Import-Clixml -LiteralPath $files[0].FullName
    $values = @{}
    foreach ($name in '${Object.keys(roles).join("','")}') {
      $secret = $bundle[$name]
      if ($secret -isnot [Security.SecureString] -or !$secret.Length) { exit 1 }
      $values[$name] = [Net.NetworkCredential]::new('', $secret).Password
      $secret.Dispose()
    }
    [Console]::Write(($values | ConvertTo-Json -Compress))
  `;
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const values = JSON.parse(execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true, timeout: 15000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  }));
  for (const [name, role] of Object.entries(roles)) {
    if (!validEndpoint(values[name], role)) throw new Error('Invalid protected credential.');
  }
  for (const name of Object.keys(roles)) process.env[name] = values[name];
  Object.assign(process.env, {
    PORT: '5000', FITPOD_LOCAL_API_TLS_PORT: '5001', FITPOD_LOCAL_MOBILE_TLS_HOST: '',
    FITPOD_LOCAL_ADMIN: 'true', FITPOD_LOCAL_STAFF_OPERATOR: 'false',
    FITPOD_LOCAL_PAUSE_JOBS: 'true', FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false',
    PAYHERE_SANDBOX: 'true', DATABASE_NEON_BRANCH_ID: 'br-green-sunset-ao1gag58',
    FITPOD_BOOKING_PUBLICATION_BRANCH: 'br-green-sunset-ao1gag58',
    DOTENV_OVERRIDE: 'false', DOTENV_CONFIG_OVERRIDE: 'false', DOTENV_QUIET: 'true',
  });
}

module.exports = { protectedLan, validEndpoint, loadLan };
