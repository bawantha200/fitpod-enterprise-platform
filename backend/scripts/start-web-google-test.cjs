const { createServer } = require('node:https');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { readTestDatabase, verifyTestDatabase } = require('./android-dev-test-database.cjs');

const host = 'localhost:5173';
const origin = `https://${host}`;
const writes = new Set(['/api/auth/google/web/nonce', '/api/auth/google/web', '/api/auth/login',
  '/api/auth/register', '/api/auth/logout']);
const profileWrites = new Set(['PATCH /api/auth/profile', 'PATCH /api/auth/profile/measurements', 'POST /api/auth/profile/password', 'POST /api/auth/google/web/link',
  'PUT /api/auth/profile/photo', 'DELETE /api/auth/profile/photo']);

async function main() {
  const target = readTestDatabase(process.env);
  if (process.env.NODE_ENV !== 'development' || process.env.DIRECT_SOCIAL_AUTH_ENABLED !== 'true' ||
      !/^[\w-]+\.apps\.googleusercontent\.com$/.test(process.env.GOOGLE_WEB_CLIENT_ID || '') ||
      target.database !== 'fitpod_db' || target.endpoint !== 'ep-broad-math-aopbqy5h' ||
      target.expectedBranch !== 'br-empty-thunder-aomginpm') throw new Error('Invalid test configuration.');
  const directory = join(process.env.LOCALAPPDATA, 'FitPod', 'local-https');
  const tls = { cert: readFileSync(join(directory, 'localhost.pem')), key: readFileSync(join(directory, 'localhost-key.pem')),
    minVersion: 'TLSv1.2' };
  const verified = await verifyTestDatabase(target);
  if (!verified.branchMatches || !verified.writableCompute || verified.missingColumns.length) throw new Error('Test schema unavailable.');
  process.env.DATABASE_URL = target.options.connectionString;
  process.env.JWT_SECRET = randomBytes(64).toString('hex');
  const pool = require('../src/shared/db/db');
  try {
    const { createAuthRouter, createDirectSocialComposition, handleDirectSocialBodyError } =
      require('../src/modules/customer-identity');
    const app = express();
    app.locals.customerAuthOnly = true;
    app.use((req, res, next) => {
      res.set('Cache-Control', 'no-store');
      const allowed = req.method === 'GET' && req.path === '/api/auth/me' ||
        req.method === 'GET' && (req.path === '/api/auth/profile' || req.path === '/api/auth/profile/photo') ||
        req.get('Origin') === origin && (req.method === 'POST' && writes.has(req.path) ||
          process.env.FITPOD_PROFILE_TEST_WRITES === 'true' && profileWrites.has(`${req.method} ${req.path}`));
      if (!req.secure || req.get('Host') !== host || !allowed) return res.sendStatus(403);
      res.once('finish', () => console.info('Google web test', req.method, req.path, res.statusCode));
      next();
    });
    app.use('/api/auth', rateLimit({ windowMs: 60_000, max: 15 }), express.json({ limit: '40kb', inflate: false }),
      createAuthRouter(createDirectSocialComposition(pool)), handleDirectSocialBodyError);
    await once(createServer(tls, app).listen(5002, '127.0.0.1'), 'listening');
    console.info('Isolated Google web authentication is listening on loopback HTTPS port 5002.');
  } catch (error) {
    await pool.end();
    throw error;
  }
}

main().catch(() => {
  console.error('Isolated Google web authentication could not start. Check local TLS and the approved test configuration.');
  process.exitCode = 1;
});
