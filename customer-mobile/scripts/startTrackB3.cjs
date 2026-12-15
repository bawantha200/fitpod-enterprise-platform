const { spawn } = require('node:child_process');
const { resolve } = require('node:path');

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(EXPO_PUBLIC_|EXPO_TOKEN$|EXPO_NO_CLIENT_ENV_VARS$|DATABASE|PG|JWT_|GOOGLE_|FACEBOOK_|NEON_|BETTER_AUTH_|PAYHERE_)/i.test(key),
));
Object.assign(env, {
  CI: '1',
  EXPO_NO_DOTENV: '1',
  EXPO_NO_TELEMETRY: '1',
  EXPO_OFFLINE: '1',
  FITPOD_ISOLATED_ENTRY: 'b3',
});

const project = resolve(__dirname, '..');
const cli = require.resolve('expo/bin/cli');
// Expo 58 treats --offline and --localhost as mutually exclusive CLI options.
// EXPO_OFFLINE keeps network discovery disabled while --localhost binds the packager.
const server = spawn(process.execPath, [cli, 'start', '--dev-client', '--localhost', '--port', '8094'], {
  cwd: project, env, stdio: 'inherit',
});
server.on('error', () => {
  console.error('Could not start the isolated Expo development server.');
  process.exitCode = 1;
});
server.on('exit', code => { process.exitCode = code ?? 1; });
