'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');
const { discoverLan } = require('../../scripts/lan-development.cjs');
const { startLanMetro, waitForMetro } = require('./lan-metro.cjs');

async function start() {
  const args = process.argv.slice(2);
  const override = ['--usb', '--lan', '--lan-secure'].includes(args[0]) ? args.shift().slice(2) : undefined;
  const profile = readLocalDevelopmentProfile({ override });
  const env = { ...process.env };
  delete env.EXPO_PUBLIC_FITPOD_PROFILE;
  delete env.FITPOD_DEVELOPMENT_APP;
  const root = join(__dirname, '..');
  const expo = require.resolve('expo/bin/cli');
  if (profile.usb) {
    env.EXPO_PUBLIC_FITPOD_PROFILE = 'usb';
    env.EXPO_PUBLIC_API_URL = 'https://127.0.0.1:5105/api';
    env.EXPO_PACKAGER_PROXY_URL = 'http://localhost:8098';
  } else if (profile.lan) {
    const tracing = profile.simpleLan && args.includes('--trace');
    if (tracing) args.splice(args.indexOf('--trace'), 1);
    if (args.some(arg => arg !== '--clear')) throw new Error('LAN accepts --clear and Simple LAN also accepts --trace.');
    process.env.FITPOD_DEVELOPMENT_APP = env.FITPOD_DEVELOPMENT_APP = 'true';
    const { exp } = require('expo/config').getConfig(root);
    args.push('--scheme', require('expo-dev-client/getDefaultScheme')(exp));
    const lan = discoverLan(process.env, profile.simpleLan);
    const trace = tracing ? event => console.log(`[FitPod LAN] ${event}`) : undefined;
    const relay = await startLanMetro(lan, env, trace);
    // Expo handles Ctrl+C itself. Keep its Metro listener and the relay in
    // the same process so a console shutdown cannot strand either one.
    process.once('exit', relay.stop);
    try {
      process.chdir(root);
      Object.assign(process.env, env);
      process.argv.splice(1, process.argv.length - 1, expo, 'start', '--dev-client', '--localhost', '--port', '8099', ...args);
      require(expo);
      await waitForMetro(lan, relay);
    } catch (error) {
      relay.stop();
      console.error(error.message);
      process.exit(1);
    }
    return;
  }
  const child = spawn(process.execPath, [expo, 'start', '--dev-client', '--localhost', '--port', '8098', ...args], {
    cwd: root, env, stdio: 'inherit', windowsHide: false,
  });
  child.once('exit', (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 1);
  });
  child.once('error', () => {
    console.error('Unable to start Expo Metro.');
    process.exitCode = 1;
  });
}

start().catch(error => {
  console.error(error.code === 'ENOENT' ? 'Run npm ci and complete the FitPod LAN certificate setup.' : error.message);
  process.exitCode = 1;
});
