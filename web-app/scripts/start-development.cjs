'use strict';

const { dirname, join } = require('node:path');
const { alreadyRunning } = require('../../scripts/customer-test-health.cjs');

async function start() {
  const { loadEnv } = await import('vite');
  const args = process.argv.slice(2);
  const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : 'development';
  const env = loadEnv(mode, process.cwd(), 'FITPOD_LOCAL_');
  const standardLaunch = !args.length || args.join(' ') === '--mode customer-test';
  if (standardLaunch && env.FITPOD_LOCAL_API_TLS_PORT === '5004') {
    if (await alreadyRunning(5173, { ...process.env, ...env })) {
      console.log('FitPod customer test website is already running at https://localhost:5173');
      return;
    }
  }
  const cli = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
  process.argv[1] = cli;
  await import(require('node:url').pathToFileURL(cli).href);
}

start().catch(error => {
  console.error(error.code === 'ERR_MODULE_NOT_FOUND'
    ? 'Frontend dependencies missing. Stop Vite and run npm ci --include=dev in web-app.'
    : error.message);
  process.exitCode = 1;
});
