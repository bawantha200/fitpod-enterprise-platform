'use strict';

const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { config } = require('dotenv');
const { TARGETS, runtimeRoles, validateRuntimeTargets } = require('../src/config/sharedDatabaseTarget');

const root = join(__dirname, '..');
config({ path: join(root, '.env'), quiet: true });
const target = TARGETS.releaseQualification;

try {
  const options = process.argv.slice(2);
  if (options.some(option => option !== '--usb') || options.length > 1) {
    throw new Error('Release qualification accepts only the optional --usb switch.');
  }
  const roleVariables = {
    ...runtimeRoles,
    FITPOD_SHARED_STAFF_DATABASE_URL: 'fitpod_staff_app',
    FITPOD_CAFE_DATABASE_URL: 'fitpod_cafe_runtime',
  };
  const urls = {};
  for (const [key, role] of Object.entries(roleVariables)) {
    const url = URL.parse(process.env[key] || '');
    if (!url || url.username !== role || !url.password ||
        ![TARGETS.production.host, TARGETS.qualification.host, target.host].includes(url.hostname.replace(/-pooler(?=\.)/, ''))) {
      throw new Error(`A reviewed runtime credential for ${role} is required.`);
    }
    url.hostname = target.host;
    url.port = '';
    url.pathname = '/fitpod_db';
    url.hash = '';
    url.search = '?sslmode=verify-full&channel_binding=require';
    urls[key] = url.href;
  }
  Object.assign(process.env, urls, {
    NODE_ENV: 'development',
    FITPOD_SHARED_DATABASE_TARGET: 'release-qualification',
    DATABASE_NEON_BRANCH_ID: target.branch,
    FITPOD_BOOKING_PUBLICATION_BRANCH: target.branch,
    FITPOD_LOCAL_ADMIN: 'true',
    FITPOD_LOCAL_PAUSE_JOBS: 'true',
    FITPOD_LOCAL_SHARED_ACCEPTANCE: 'false',
    FITPOD_LOCAL_API_TLS_PORT: '5106',
    FITPOD_LOCAL_PROFILE: '',
    FITPOD_LOCAL_PROFILE_FILE: '',
    FITPOD_LOCAL_MOBILE_TLS_HOST: '',
    PAYHERE_SANDBOX: 'true',
    FITPOD_ADMIN_SETUP_DATABASE_URL: '',
    JWT_SECRET: randomBytes(32).toString('hex'),
    STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('hex'),
  });
  validateRuntimeTargets(process.env, { local: true, requireRestricted: true });
  require('./start-development.cjs');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
