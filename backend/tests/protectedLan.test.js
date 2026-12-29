'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { protectedLan, validEndpoint } = require('../scripts/protected-lan.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-lan-profile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'FitPod', 'development');
  fs.mkdirSync(dir, { recursive: true });
  return { dir, env: { LOCALAPPDATA: root } };
}

test('LAN discovery preserves USB and unconfigured profiles and rejects ambiguous or missing bundles', t => {
  const { dir, env } = fixture(t);
  const select = () => protectedLan({}, env, 'win32');
  assert.equal(select(), false);
  assert.throws(() => protectedLan({ selectedProfile: 'protected-lan' }, env, 'win32'));
  assert.throws(() => protectedLan({ selectedProfile: 'protected-lan' }, env, 'linux'));
  fs.writeFileSync(path.join(dir, 'start-lan-development.ps1'), '');
  assert.throws(select);
  fs.writeFileSync(path.join(dir, 'runtime-' + randomUUID() + '.clixml'), '');
  assert.equal(select(), true);
  fs.writeFileSync(path.join(dir, 'runtime-' + randomUUID() + '.clixml'), '');
  assert.throws(select);
  assert.equal(protectedLan({ usb: true }, env, 'win32'), false);
  assert.equal(protectedLan({}, env, 'darwin'), false);
});

test('LAN validation pins role, host, database and both TLS options', () => {
  const role = 'fitpod_shared_runtime';
  const value = 'postgresql://' + role + ':' + randomUUID() + '%2F%2B@ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech:5432/fitpod_db?sslmode=verify-full&channel_binding=require';
  assert.equal(validEndpoint(value, role), true);
  assert.equal(validEndpoint(value, 'fitpod_cafe_runtime'), false);
  for (const bad of [undefined, value.replace(role, 'neondb_owner'), value.replace('.c-2', '-pooler.c-2'),
    value.replace('fitpod_db', 'other'), value.replace('verify-full','require'), value.replace('%2F','%ZZ'),
    value.replace('%2F','%00'), value.split('&')[0], value + '&extra=1']) {
    assert.equal(validEndpoint(bad, role), false);
  }
});

test('Windows DPAPI preload requires four correct entries before the server runs', {
  skip: process.platform !== 'win32',
}, t => {
  const { dir, env } = fixture(t);
  const file = path.join(dir, 'runtime-' + randomUUID() + '.clixml');
  const shell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const setup = String.raw`
    $ErrorActionPreference='Stop'
    $b=@{}
    $roles=@{DATABASE_URL='fitpod_shared_runtime'; FITPOD_BOOKING_DATABASE_URL='fitpod_booking_v4';
      FITPOD_BOOKING_PUBLISHER_DATABASE_URL='fitpod_booking_publisher'; FITPOD_CAFE_DATABASE_URL='fitpod_cafe_runtime'}
    foreach ($k in $roles.Keys) {
      $s='postgresql://'+$roles[$k]+':'+[guid]::NewGuid().ToString()+'@ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech/fitpod_db?sslmode=verify-full&channel_binding=require'
      $b[$k]=ConvertTo-SecureString $s -AsPlainText -Force
    }
    if ($env:INCOMPLETE -eq 'yes') { $b.Remove('FITPOD_CAFE_DATABASE_URL') }
    $b | Export-Clixml -LiteralPath $env:FIXTURE -Force
  `;
  const childEnv = { ...env, SystemRoot: process.env.SystemRoot, DATABASE_URL:'invalid', PORT:'9999' };
  for (const incomplete of ['yes', 'no']) {
    const made = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', setup], {
      env: { ...process.env, FIXTURE:file, INCOMPLETE:incomplete }, stdio:'ignore', windowsHide:true,
    });
    assert.equal(made.status, 0);
    const check = spawnSync(process.execPath, ['--require', require.resolve('../scripts/load-protected-lan.cjs'),
      '-e', "process.exit(process.env.PORT==='5000' && process.env.FITPOD_LOCAL_PAUSE_JOBS==='true' && process.env.DATABASE_URL.includes('fitpod_shared_runtime') ? 0 : 2)",
      '--', 'fixture', '--local-development'], { env:childEnv, windowsHide:true, encoding:'utf8' });
    assert.equal(check.status, incomplete === 'yes' ? 1 : 0);
    assert.equal(check.stdout.length, 0);
    assert.equal(check.stderr.includes('postgres'), false);
  }
});
