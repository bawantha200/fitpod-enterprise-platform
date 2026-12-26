const express = require('express');
const rateLimit = require('express-rate-limit');
const customerAuth = require('../middleware/customerAuth');
const profile = require('../services/customerProfile');

const router = express.Router();
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, customerAuth);
router.use('/photo', require('./profilePhotoRoutes'));

function respond(operation) {
  return async (req, res) => {
    if (req.method !== 'GET' && !req.is('application/json')) {
      return res.status(415).json({ success: false, message: 'A JSON request is required.' });
    }
    try {
      return res.json({ success: true, data: await operation(req.user.id, req.body, req.get('Authorization'), req) ?? null });
    } catch (error) {
      const status = error.statusCode || 500;
      return res.status(status).json({ success: false, message: status < 500 ? error.message : 'FitPod could not complete the profile request. Try again.' });
    }
  };
}

const enabled = req => Boolean(req.app.locals.passwordEstablishment);
router.get('/', respond((id, _body, _auth, req) => profile.getProfile(id, undefined, enabled(req))));
router.patch('/', respond((id, body, _auth, req) => profile.updatePersonal(id, body, enabled(req))));

const setupLimit = rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: req => req.user.id,
  message: { message: 'Too many attempts. Try again in a minute.' } });
for (const action of ['nonce', 'verify', 'complete']) {
  router.post('/password/setup/' + action, setupLimit, async (req, res) => {
    if (!enabled(req)) return res.sendStatus(404);
    if (!req.secure || req.get('Origin') !== 'https://' + req.get('Host') ||
        (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')) return res.sendStatus(403);
    if (!req.is('application/json')) return res.sendStatus(415);
    try {
      const data = await req.app.locals.passwordEstablishment[action](req.customerSession, req.body || {});
      res.json({ success: true, data });
    } catch (error) {
      const status = [400, 401, 403].includes(error.statusCode) ? 403 : 503;
      res.status(status).json({ success: false, message: status === 403
        ? 'Verify your linked Google account again.' : 'Password setup is temporarily unavailable.' });
    }
  });
}
router.patch('/measurements', respond(profile.updateMeasurements));
router.post('/password', rateLimit({ windowMs: 60_000, limit: 4, message: {
  success: false, message: 'Too many password attempts. Wait a minute and try again.',
} }), respond(profile.changePassword));
router.use((_error, _req, res, _next) => {
  res.status(500).json({ success: false, message: 'FitPod could not verify your customer session. Try again.' });
});

module.exports = router;
