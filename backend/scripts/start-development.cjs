'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');

const root = join(__dirname, '..');
let profile;
try { profile = readLocalDevelopmentProfile(); } catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (profile.usb && process.platform !== 'win32') {
  console.error('The USB DPAPI profile is Windows-only. Use approved environment configuration on this operating system.');
  process.exit(1);
}

const command = process.platform === 'win32' && profile.usb ? 'powershell.exe' : process.execPath;
const args = process.platform === 'win32' && profile.usb
  ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, 'start-usb-development.ps1')]
  : [join(__dirname, 'start-nodemon.cjs')];
const child = spawn(command, args, { cwd: root, env: process.env, stdio: 'inherit', windowsHide: false });
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start the local backend.', error.message); process.exitCode = 1; });
