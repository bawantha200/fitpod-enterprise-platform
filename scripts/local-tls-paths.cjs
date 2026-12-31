'use strict';

const { join } = require('node:path');

function localTlsPaths(env) {
  const directory = join(__dirname, '..', '.local-https');
  return {
    cert: env.FITPOD_LOCAL_TLS_CERT || join(directory, 'localhost.pem'),
    key: env.FITPOD_LOCAL_TLS_KEY || join(directory, 'localhost-key.pem'),
    ca: env.FITPOD_LOCAL_TLS_CA || join(directory, 'ca.pem'),
  };
}

module.exports = { localTlsPaths };
