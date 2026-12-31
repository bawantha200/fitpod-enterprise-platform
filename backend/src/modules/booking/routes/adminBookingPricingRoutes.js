const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const controller = require('../controllers/adminBookingPricingController');
const {
  rejectUnknownFields,
  validatePricingRequest,
  validatePricingRuleId,
  validatePricingPodQuery,
  validateCreatePricingRule,
  validateUpdatePricingRule,
  validatePricingActivation,
} = require('../validators/adminBookingPricingValidators');

const failClosedAdminPricing = (req, res) => res.status(503).json({
  success: false,
  message: 'Admin booking pricing routes are unavailable until verified Admin authorization is injected.',
  code: 'ADMIN_AUTH_UNAVAILABLE',
});

// The caller must inject middleware that has already verified Admin identity.
// The caller injects the verified Admin middleware at the application boundary.
const createAdminBookingPricingRouter = ({ verifiedAdminMiddleware, handlers = controller } = {}) => {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.use(typeof verifiedAdminMiddleware === 'function' ? verifiedAdminMiddleware : failClosedAdminPricing);
  router.get('/', requireAdminPermission('admin.pricing.read'), validatePricingPodQuery, validatePricingRequest, handlers.list);
  router.get('/:id', requireAdminPermission('admin.pricing.read'), validatePricingPodQuery, validatePricingRuleId, validatePricingRequest, handlers.get);
  router.post('/', requireAdminPermission('admin.pricing.update'), rejectUnknownFields(['rule_name', 'start_time', 'end_time', 'price_per_hour', 'applicable_days']),
    validatePricingPodQuery, validateCreatePricingRule, validatePricingRequest, handlers.create);
  router.patch('/:id/activation', requireAdminPermission('admin.pricing.update'), validatePricingPodQuery, validatePricingRuleId, validatePricingRequest,
    rejectUnknownFields(['is_active', 'expected_updated_at']), validatePricingActivation, validatePricingRequest, handlers.activation);
  router.patch('/:id', requireAdminPermission('admin.pricing.update'), validatePricingPodQuery, validatePricingRuleId, validatePricingRequest,
    rejectUnknownFields(['rule_name', 'start_time', 'end_time', 'price_per_hour', 'applicable_days', 'expected_updated_at']),
    validateUpdatePricingRule, validatePricingRequest, handlers.update);
  return router;
};

module.exports = {
  createAdminBookingPricingRouter,
  failClosedAdminPricing,
  router: createAdminBookingPricingRouter(),
};
