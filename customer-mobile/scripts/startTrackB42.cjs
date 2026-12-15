const { spawn } = require('node:child_process');
const { resolve } = require('node:path');

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(EXPO_PUBLIC_|EXPO_TOKEN$|EXPO_NO_CLIENT_ENV_VARS$|FITPOD_B42_|DATABASE|PG|JWT_|GOOGLE_|FACEBOOK_|NEON_|BETTER_AUTH_|PAYHERE_|NODE_OPTIONS$)/i.test(key),
));
Object.assign(env, {
  CI: '1', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1',
  FITPOD_ISOLATED_ENTRY: 'b42',
});
const project = resolve(__dirname, '..');
const server = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--dev-client', '--localhost', '--port', '8095'], {
  cwd: project, env, stdio: 'inherit',
});
server.on('error', () => {
  console.error('Could not start the Google qualification development server.');
  process.exitCode = 1;
});
server.on('exit', code => { process.exitCode = code ?? 1; });
