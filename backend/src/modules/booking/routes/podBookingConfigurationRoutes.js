'use strict';

const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const { createPodBookingConfigurationController } = require('../controllers/podBookingConfigurationController');

const uuid = (req, res, next) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.podId)) return res.status(400).json({ success: false, message: 'A valid podId is required.', code: 'VALIDATION_FAILED' });
  return next();
};

const createPodBookingConfigurationRouter = ({ verifiedAdminMiddleware, handlers = createPodBookingConfigurationController() } = {}) => {
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(typeof verifiedAdminMiddleware === 'function' ? verifiedAdminMiddleware : (_req, res) => res.status(503).json({ success: false, message: 'Pod booking configuration is unavailable until verified Admin authorization is injected.', code: 'ADMIN_AUTH_UNAVAILABLE' }));
  router.get('/:podId', requireAdminPermission('admin.booking_config.read'), uuid, handlers.get);
  router.patch('/:podId', requireAdminPermission('admin.booking_config.update'), uuid, express.json({ limit: '256kb', inflate: false }), handlers.update);
  return router;
};

module.exports = { createPodBookingConfigurationRouter };
