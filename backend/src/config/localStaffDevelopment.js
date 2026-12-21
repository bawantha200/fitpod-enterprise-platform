const { spawnSync } = require('node:child_process');
const path = require('node:path');

const gates = ['API', 'RBAC', 'MANAGEMENT', 'WRITERS'];

function configureLocalStaffDevelopment({ operator, origin }) {
  for (const gate of gates) process.env[`FITPOD_SHARED_STAFF_${gate}`] = 'false';
  delete process.env.FITPOD_SHARED_STAFF_DATABASE_URL;
  if (!operator) return;
  if (process.platform !== 'win32' || !origin?.startsWith('https://localhost:')) {
    throw new Error('The local Staff operator requires Windows Credential Manager and the HTTPS development origin.');
  }

  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const helper = path.resolve(__dirname, '../../scripts/staff-operator-credential.ps1');
  const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
    '$ErrorActionPreference = "Stop"; . $env:FITPOD_CREDENTIAL_HELPER; [Console]::Write((Get-FitPodStaffOperatorCredential))'], {
    env: { ...process.env, FITPOD_CREDENTIAL_HELPER: helper },
    encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16_384,
  });
  if (result.status !== 0 || !result.stdout?.trim()) {
    throw new Error('The operator Staff runtime credential is unavailable in Windows Credential Manager.');
  }

  process.env.FITPOD_SHARED_STAFF_DATABASE_URL = result.stdout.trim();
  process.env.FITPOD_SHARED_STAFF_ORIGIN = origin;
  process.env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN = origin;
  for (const gate of gates) process.env[`FITPOD_SHARED_STAFF_${gate}`] = 'true';
}

module.exports = { configureLocalStaffDevelopment };
