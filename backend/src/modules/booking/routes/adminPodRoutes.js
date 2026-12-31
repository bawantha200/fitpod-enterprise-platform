const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const controller = require('../controllers/adminPodController');
const validateRequest = require('../../../shared/http/validateRequest');
const {
  validatePodId,
  rejectUnsupportedFields,
  validateCreatePod,
  validateUpdatePod,
} = require('../validators/adminPodValidators');

const failClosedAdminPods = (req, res) => res.status(503).json({
  success: false,
  message: 'Admin pod routes are unavailable until verified Admin authorization is injected.',
  code: 'ADMIN_AUTH_UNAVAILABLE',
});

const createAdminPodRouter = ({ verifiedAdminMiddleware, handlers = controller } = {}) => {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.use(typeof verifiedAdminMiddleware === 'function' ? verifiedAdminMiddleware : failClosedAdminPods);
  router.get('/', requireAdminPermission('admin.pods.read'), handlers.list);
  router.get('/:id', requireAdminPermission('admin.pods.read'), validatePodId, validateRequest, handlers.get);
  router.post('/', requireAdminPermission('admin.pods.update'), rejectUnsupportedFields, validateCreatePod, validateRequest, handlers.create);
  router.patch('/:id', requireAdminPermission('admin.pods.update'), validatePodId, rejectUnsupportedFields, validateUpdatePod, validateRequest, handlers.update);
  router.post('/:id/maintenance', requireAdminPermission('admin.pods.maintenance'), validatePodId, express.json({ limit: '2kb', inflate: false }), (req, res, next) => {
    if (typeof req.body?.maintenance !== 'boolean') return res.status(400).json({ success: false, message: 'maintenance must be a boolean.', code: 'VALIDATION_FAILED' });
    return handlers.maintenance(req, res, next);
  });
  return router;
};

module.exports = { createAdminPodRouter, failClosedAdminPods, router: createAdminPodRouter() };
