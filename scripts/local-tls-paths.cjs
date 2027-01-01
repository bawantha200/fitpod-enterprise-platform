'use strict';

const { join, isAbsolute } = require('node:path');
const { existsSync } = require('node:fs');

function localTlsPaths(env, exists = existsSync) {
  let directory = join(__dirname, '..', '.local-https');
  // The Windows setup helper installs a complete set outside the checkout.
  // Never combine a partial repository set with a different certificate issuer.
  const files = ['localhost.pem', 'localhost-key.pem', 'ca.pem'];
  if (env.LOCALAPPDATA && isAbsolute(env.LOCALAPPDATA) &&
      !files.some(file => exists(join(directory, file)))) {
    const installed = join(env.LOCALAPPDATA, 'FitPod', 'local-https');
    if (files.every(file => exists(join(installed, file)))) directory = installed;
  }
  return {
    cert: env.FITPOD_LOCAL_TLS_CERT || join(directory, 'localhost.pem'),
    key: env.FITPOD_LOCAL_TLS_KEY || join(directory, 'localhost-key.pem'),
    ca: env.FITPOD_LOCAL_TLS_CA || join(directory, 'ca.pem'),
  };
}

module.exports = { localTlsPaths };
