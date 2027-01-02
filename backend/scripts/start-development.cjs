'use strict';

const { spawn, execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { config } = require('dotenv');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');
const { discoverLan } = require('../../scripts/lan-development.cjs');
const { isQualificationTarget, validateRuntimeTargets } = require('../src/config/sharedDatabaseTarget');

const root = join(__dirname, '..');
config({ path: join(root, '.env'), quiet: true });

try {
  const switches = { '--usb': 'usb', '--lan': 'lan', '--lan-secure': 'lan-secure' };
  const args = process.argv.slice(2);
  const override = switches[args[0]];
  if (args.length && (!override || args.length > 1)) throw new Error('Choose --usb, --lan or --lan-secure.');
  const profile = readLocalDevelopmentProfile({ override });
  const env = { ...process.env };
  if (env.NODE_ENV === 'production') throw new Error('Local development cannot run in production mode.');
  env.NODE_ENV = 'development';
  env.FITPOD_LOCAL_ADMIN ||= 'true';
  if (env.PAYHERE_SANDBOX && env.PAYHERE_SANDBOX !== 'true') throw new Error('Local development requires PayHere sandbox mode.');
  env.PAYHERE_SANDBOX = 'true';
  env.FITPOD_LOCAL_PAUSE_JOBS ||= 'true';
  if (!env.FITPOD_SHARED_DATABASE_TARGET) throw new Error('Set FITPOD_SHARED_DATABASE_TARGET explicitly in backend/.env.');
  if (env.FITPOD_LOCAL_SHARED_ACCEPTANCE === 'true') throw new Error('Remove FITPOD_LOCAL_SHARED_ACCEPTANCE and supply the restricted runtime URLs in backend/.env.');
  const target = validateRuntimeTargets(env, { local: true, requireRestricted: true });
  if (isQualificationTarget(target) && !env.FITPOD_SHARED_STAFF_DATABASE_URL) {
    throw new Error('FITPOD_SHARED_STAFF_DATABASE_URL (fitpod_staff_app) is required for qualification.');
  }

  if (profile.simpleLan && isQualificationTarget(target)) {
    throw new Error('Qualification contains copied data. Use Secure LAN or USB for mobile development.');
  }
  const serverArgs = [];
  if (profile.usb || profile.lan) {
    Object.assign(env, {
      PORT: '5105',
      FITPOD_LOCAL_ADMIN: 'true',
      FITPOD_LOCAL_API_TLS_PORT: '5106',
      FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false',
      FITPOD_LOCAL_PAUSE_JOBS: 'true',
    });
    if (profile.usb) {
      env.FITPOD_LOCAL_MOBILE_TLS_HOST = '127.0.0.1';
    } else {
      const lan = discoverLan(env, profile.simpleLan);
      if (profile.simpleLan) {
        env.FITPOD_SIMPLE_LAN_HOST = lan.address;
        serverArgs.push('--fitpod-simple-lan');
      } else {
        if (!env.FITPOD_LAN_TLS_DIR) {
          execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
            join(__dirname, 'setup-lan-tls.ps1'), '-Address', lan.address], { stdio: 'inherit', env });
        }
        env.FITPOD_LOCAL_MOBILE_TLS_HOST = lan.address;
        serverArgs.push('--fitpod-lan');
      }
      console.log(`${lan.simple ? 'Simple' : 'Secure'} LAN | ${lan.name} | Metro ${lan.metro} | Customer ${lan.api}`);
    }
  }

  const child = spawn(process.execPath, [join(__dirname, 'start-nodemon.cjs'), ...serverArgs], {
    cwd: root, env, stdio: 'inherit',
  });
  child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
  child.once('error', () => { console.error('Unable to start the local backend.'); process.exitCode = 1; });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
