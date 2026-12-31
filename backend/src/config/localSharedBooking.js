'use strict';

const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

const roles = [
  ['DATABASE_URL', 'fitpod_shared_runtime'],
  ['FITPOD_BOOKING_DATABASE_URL', 'fitpod_booking_v4'],
  ['FITPOD_BOOKING_PUBLISHER_DATABASE_URL', 'fitpod_booking_publisher'],
];

function configureLocalSharedBooking(env = process.env) {
  if (env.FITPOD_LOCAL_SHARED_ACCEPTANCE !== 'true') return;
  if (process.platform !== 'win32' || !env.LOCALAPPDATA || env.NODE_ENV === 'production') {
    throw new Error('Shared acceptance credentials require the Windows local development launcher.');
  }
  const root = join(env.LOCALAPPDATA, 'FitPod');
  const tls = join(root, 'm026-lan');
  const patch = {};
  for (const [key, role] of roles) {
    const unlock = "$ErrorActionPreference='Stop';" +
      `$path=Join-Path $env:LOCALAPPDATA 'FitPod/m026-083a/${role}.dpapi';` +
      "$secret=Get-Content -LiteralPath $path | ConvertTo-SecureString;" +
      "[Console]::Write([Net.NetworkCredential]::new('',$secret).Password)";
    let password;
    try {
      password = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', unlock], {
        encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      throw new Error(`Could not unlock the local ${role} credential.`);
    }
    if (!/^[A-Za-z0-9+/]{64}$/.test(password)) throw new Error(`Invalid local ${role} credential.`);
    const url = new URL(`postgres://${role}@ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech/fitpod_db?sslmode=verify-full&channel_binding=require`);
    url.password = password;
    patch[key] = url.href;
  }
  Object.assign(env, patch, {
    FITPOD_LOCAL_ADMIN: 'true',
    FITPOD_LOCAL_API_TLS_PORT: '5106',
    FITPOD_LOCAL_MOBILE_TLS_HOST: '192.168.1.36',
    FITPOD_LOCAL_MOBILE_TLS_CERT: join(tls, 'server.pem'),
    FITPOD_LOCAL_MOBILE_TLS_KEY: join(tls, 'server-key.pem'),
    FITPOD_BOOKING_PUBLICATION_BRANCH: 'br-green-sunset-ao1gag58',
    DATABASE_NEON_BRANCH_ID: 'br-green-sunset-ao1gag58',
    PORT: '5105',
    PAYHERE_SANDBOX: 'true',
    FITPOD_LOCAL_PAUSE_JOBS: 'false',
    GROUP_BOOKING_CREATION_ENABLED: 'true',
    GROUP_BOOKING_SETTLEMENT_ENABLED: 'true',
    PAID_BOOKING_CANCELLATION_ENABLED: 'true',
  });
}

module.exports = { configureLocalSharedBooking };
