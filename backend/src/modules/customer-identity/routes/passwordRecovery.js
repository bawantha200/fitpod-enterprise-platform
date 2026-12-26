const rateLimit = require('express-rate-limit');
const { createRecovery, delivery } = require('../services/passwordRecovery');
const customerAuth = require('../middleware/customerAuth');
const pool = require('../../../shared/db/db');

module.exports = function mountRecovery(router, send = delivery(process.env)) {
  const service = createRecovery(pool, send, process.env.FITPOD_RESET_TEST_RECIPIENT);
  function available(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!send) return res.status(503).json({ message: 'Password recovery is not available yet.' });
    if (!req.is('application/json')) return res.sendStatus(415);
    next();
  }
  const limit = count => rateLimit({ windowMs: 900000, limit: count,
    message: { message: 'Too many attempts. Please try again later.' } });
  function authenticateProfile(req, res, next) {
    if (req.body?.profile === true) return customerAuth(req, res, next);
    next();
  }
  router.post('/forgot-password', available, limit(6), authenticateProfile, async (req, res) => {
    const email = req.body?.email;
    // Only report provider outcomes for a verified session's own account.
    if (req.body?.profile === true) {
      try {
        const result = await service.request(email, req.user.id);
        if (!result) return res.status(503).json({ message: 'Recovery unavailable for this account.' });
        if (result === 'cooldown') return res.set('Retry-After', '120').sendStatus(429);
        return res.status(202).json({ message: 'Request accepted.' });
      } catch {
        return res.status(503).json({ message: 'Could not process the reset request.' });
      }
    }
    res.status(202).json({ message: 'If eligible, you will receive a password reset email.' });
    // Keep database and provider timing out of the response.
    setImmediate(() => service.request(email).catch(() => console.error('Customer reset delivery failed')));
  });
  router.post('/reset-password', available, limit(12), async (req, res) => {
    try {
      if (await service.reset(req.body || {})) return res.status(204).end();
      return res.status(400).json({ message: 'Invalid or expired link. Request a new password reset.' });
    } catch {
      return res.status(503).json({ message: 'Password recovery is temporarily unavailable.' });
    }
  });
};
