const express = require('express');
const rateLimit = require('express-rate-limit');
const photo = require('../services/customerProfilePhoto');

const router = express.Router();
const writeLimit = rateLimit({ windowMs: 60_000, limit: 8, keyGenerator: req => req.user.id,
  message: { success: false, message: 'Too many photo changes. Try again shortly.' } });
const sendPhoto = (res, bytes) => bytes
  ? res.set('X-Content-Type-Options', 'nosniff').type('image/webp').send(bytes)
  : res.status(204).end();

router.get('/', async (req, res) => sendPhoto(res, await photo.getPhoto(req.user.id)));
router.put('/', writeLimit, (req, res, next) => {
  if (!req.is(photo.supportedTypes) || Object.keys(req.query).length) {
    return res.status(415).json({ success: false, message: 'Choose a JPEG, PNG, or WebP image.' });
  }
  next();
}, express.raw({ type: photo.supportedTypes, limit: photo.inputLimit, inflate: false }), async (req, res) =>
  sendPhoto(res, await photo.savePhoto(req.user.id, req.body, req.is(photo.supportedTypes))));
router.delete('/', writeLimit, async (req, res) => {
  await photo.removePhoto(req.user.id);
  res.status(204).end();
});
router.use((error, _req, res, _next) => {
  if (error.code === '42P01') return res.status(503).json({ success: false, message: 'Profile photos are unavailable.' });
  const status = error.status || 500;
  const message = status === 413 ? 'Choose a photo no larger than 4 MiB. The saved image must fit within 256 KiB.'
    : status >= 500 && status !== 503 ? 'FitPod could not complete the photo request.' : error.message;
  return res.status(status).json({ success: false, message });
});

module.exports = router;
