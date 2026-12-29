'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');

// Windows cannot spawn the .cmd shim directly. Run the local CLI with this Node binary.
const nodemon = require.resolve('nodemon/bin/nodemon.js');
const lan = process.argv.includes('--protected-lan');
// Preload on every server restart, before server.js reads .env.
const options = lan ? ['--signal', 'SIGINT', '--exec', 'node --require ./scripts/load-protected-lan.cjs'] : [];
const child = spawn(process.execPath, [nodemon, ...options, 'src/server.js', '--local-development'], {
  cwd: join(__dirname, '..'),
  env: process.env,
  stdio: lan ? ['inherit', 'pipe', 'pipe'] : 'inherit',
  windowsHide: false,
});
if (lan) {
  const { isRequestLine } = require('../src/shared/http/developmentRequestLog');
  const { createInterface } = require('node:readline');
  for (const input of [child.stdout, child.stderr]) {
    createInterface({ input }).on('line', line => {
      if (input === child.stdout && isRequestLine(line)) console.info(line);
      else if (line.includes('FitPod Backend running on port 5000')) console.log('Protected LAN ready: HTTP 5000, HTTPS 5001 (loopback).');
      else if (line.includes('Protected LAN credential check failed')) console.error('Protected LAN credential check failed. Check the four DPAPI entries under this Windows account.');
      else if (line.includes('restarting due to changes')) console.log('Restarting protected LAN backend...');
      else if (line.includes('app crashed')) console.error('Backend stopped. Check credentials, certificates and ports. Nodemon is watching for changes.');
    });
  }
  console.log('Protected LAN selected. Nodemon is watching for changes.');
}
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start nodemon.', error.message); process.exitCode = 1; });
