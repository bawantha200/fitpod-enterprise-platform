'use strict';

const https = require('node:https');
const { readFileSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');

// Only reuse an authenticated local TLS endpoint with the expected test identity.
async function alreadyRunning(port, env = process.env) {
  const ca = readFileSync(env.FITPOD_LOCAL_TLS_CA ||
    join(env.LOCALAPPDATA || homedir(), 'FitPod', 'local-https', 'ca.pem'));
  return new Promise((resolve, reject) => {
    const req = https.get({
      hostname: port === 5173 ? 'localhost' : '127.0.0.1', port,
      servername: 'localhost', ca, rejectUnauthorized: true, agent: false,
      headers: { Host: 'localhost:5173' }, path: '/api/health', timeout: 5000,
    }, res => {
      res.resume();
      if (res.statusCode === 200 && res.headers['x-fitpod-test-branch'] === 'br-empty-thunder-aomginpm') {
        resolve(true);
      } else {
        reject(new Error(`Port ${port} is occupied but the FitPod test health check failed. Check port 5004 and the Vite proxy.`));
      }
    });
    req.on('timeout', () => req.destroy(new Error('Health check timed out')));
    req.on('error', err => {
      if (err.code === 'ECONNREFUSED') resolve(false);
      else reject(new Error(`Cannot verify FitPod HTTPS on port ${port} (${err.code || 'timeout'}). Check the listener and local CA.`));
    });
  });
}

module.exports = { alreadyRunning };
