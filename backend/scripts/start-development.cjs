'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');
const { discoverLan } = require('../../scripts/lan-development.cjs');

const root = join(__dirname, '..');
let profile;
let lan;
try {
  const flag = process.argv[2];
  profile = readLocalDevelopmentProfile({ override: ['--lan', '--lan-secure'].includes(flag) ? flag.slice(2) : undefined });
  if (profile.lan) {
    if (!profile.bundlePath) throw new Error('Register the approved development DPAPI bundle first.');
    lan = discoverLan(process.env, profile.simpleLan);
    console.log(`${lan.simple ? 'Simple' : 'Secure'} LAN | ${lan.name} | Metro ${lan.metro} | Customer ${lan.api}`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (profile.usb && process.platform !== 'win32') {
  console.error('The USB DPAPI profile is Windows-only. Use approved environment configuration on this operating system.');
  process.exit(1);
}

const protectedProfile = profile.usb || profile.lan;
const command = protectedProfile ? 'powershell.exe' : process.execPath;
const args = protectedProfile
  ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, 'start-usb-development.ps1')]
  : [join(__dirname, 'start-nodemon.cjs')];
if (lan) args.push('-LanHost', lan.address);
if (profile.simpleLan) args.push('-SimpleLan');
const env = { ...process.env, FITPOD_LOCAL_PROFILE_FILE: profile.file };
const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', windowsHide: false });
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start the local backend.', error.message); process.exitCode = 1; });
