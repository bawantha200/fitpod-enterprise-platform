'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');

let profile;
try { profile = readLocalDevelopmentProfile(); } catch (error) {
  console.error(error.message);
  process.exit(1);
}

const env = { ...process.env };
if (profile.usb) {
  env.EXPO_PUBLIC_API_URL = 'https://127.0.0.1:5105/api';
  env.EXPO_PACKAGER_PROXY_URL = 'http://localhost:8098';
}
const expo = join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'expo.cmd' : 'expo');
const child = spawn(expo, ['start', '--dev-client', '--localhost', '--port', '8098', ...process.argv.slice(2)], {
  cwd: join(__dirname, '..'), env, stdio: 'inherit', windowsHide: false,
});
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start Expo Metro.', error.message); process.exitCode = 1; });
