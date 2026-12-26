const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createServer } = require('node:https');
const { once } = require('node:events');

const host = 'localhost:5173';
const publicRoutes = new Set(['POST /api/auth/login', 'POST /api/auth/google/web/nonce', 'POST /api/auth/google/web',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password']);
const protectedRoutes = new Set([
  'GET /api/auth/me', 'POST /api/auth/logout', 'POST /api/auth/google/web/link',
  'GET /api/auth/profile', 'PATCH /api/auth/profile', 'PATCH /api/auth/profile/measurements',
  'POST /api/auth/profile/password', 'GET /api/auth/profile/photo', 'PUT /api/auth/profile/photo',
  'DELETE /api/auth/profile/photo',
]);
const friendRoute = /^(?:GET \/api\/friends(?:\/(?:sent|received|search\?query=[^&#]+))?|POST \/api\/friends\/request\/[\da-fA-F-]{36}|PUT \/api\/friends\/[\da-fA-F-]{36}\/(?:accept|reject)|DELETE \/api\/friends\/[\da-fA-F-]{36}\/(?:cancel|remove))$/;

function guard(started) {
  return (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-FitPod-Runtime': 'customer-identity-only' });
    const origin = req.get('Origin');
    if (!req.secure || req.get('Host') !== host ||
        ((req.method !== 'GET' || origin) && origin !== 'https://' + host) ||
        (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')) return res.sendStatus(403);
    const key = req.method + ' ' + req.originalUrl;
    if (publicRoutes.has(key)) return next();
    if (!protectedRoutes.has(key) && !friendRoute.test(key)) return res.status(404).json({
      success: false, message: 'Unavailable during customer account verification.',
    });
    try {
      const token = /^Bearer (\S+)$/.exec(req.get('Authorization') || '')?.[1];
      const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
      if (claims.userType === 'CUSTOMER' && claims.userId && Number.isSafeInteger(claims.iat) &&
          claims.iat >= started && Number.isSafeInteger(claims.exp)) return next();
    } catch { /* The customer must sign in again. */ }
    return res.status(401).json({ success: false, message: 'Sign in with your customer account.' });
  };
}

function createApp(pool) {
  const { createAuthRouter, createDirectSocialComposition, handleDirectSocialBodyError } =
    require('../src/modules/customer-identity');
  const social = createDirectSocialComposition(pool, process.env, undefined, { existingOnly: true });
  if (!social.googleWeb.isEnabled()) throw new Error('Google web configuration missing');
  const app = express();
  app.disable('x-powered-by');
  app.locals.customerAuthOnly = true;
  app.use(guard(Math.ceil(Date.now() / 1000)));
  app.use('/api/friends', require('../src/modules/customer-identity').friendRouter);
  app.use('/api/friends', (_error, _req, res, _next) =>
    res.status(503).json({ success: false, message: 'Friends are temporarily unavailable.' }));
  app.use('/api/auth', rateLimit({ windowMs: 60000, limit: 60 }),
    express.json({ limit: '40kb', inflate: false }), createAuthRouter(social), handleDirectSocialBodyError);
  return app;
}

async function main() {
  require('dotenv').config({ path: join(__dirname, '../.env'), quiet: true });
  const env = process.env;
  if (!env.JWT_SECRET || env.DATABASE_NEON_BRANCH_ID !== 'br-green-sunset-ao1gag58' ||
      new URL(env.DATABASE_URL).hostname !== 'ep-misty-wind-aop7ebup-pooler.c-2.ap-southeast-1.aws.neon.tech') {
    throw new Error('Unexpected configuration');
  }
  const pool = require('../src/shared/db/db');
  const { rows: [target] } = await pool.query("SELECT current_setting('neon.branch_id') AS branch, current_database() AS db, pg_is_in_recovery() AS replica");
  if (target.branch !== env.DATABASE_NEON_BRANCH_ID || target.db !== 'fitpod_db' || target.replica !== false) {
    throw new Error('Unexpected database');
  }
  const dir = join(env.LOCALAPPDATA, 'FitPod', 'local-https');
  const server = createServer({ cert: readFileSync(join(dir, 'localhost.pem')),
    key: readFileSync(join(dir, 'localhost-key.pem')), minVersion: 'TLSv1.2' }, createApp(pool));
  await once(server.listen(5001, '127.0.0.1'), 'listening');
  console.info('Customer Identity HTTPS 5001', target.branch, target.db);
}

if (require.main === module) main().catch(error => {
  console.error('Customer Identity startup failed', error.code || 'configuration');
  process.exit(1);
});
module.exports = { createApp, guard };
