const { successResponse } = require('../../../shared/http/apiResponse');
const { createAdminBookingPricingService } = require('../services/adminBookingPricingService');

const handlePricingError = (error, res) => {
  if (!error?.statusCode || !error?.code) {
    return res.status(500).json({
      success: false,
      message: 'Unable to process the booking pricing request.',
      code: 'BOOKING_PRICING_ERROR',
    });
  }
  const response = { success: false, message: error.message, code: error.code };
  if (error.details) response.errors = error.details;
  return res.status(error.statusCode).json(response);
};

const createAdminBookingPricingController = (service = createAdminBookingPricingService()) => ({
  list: async (req, res) => {
    try { return successResponse(res, 'Booking pricing rules retrieved.', await service.listPricingRules(req.query?.podId || null)); }
    catch (error) { return handlePricingError(error, res); }
  },
  get: async (req, res) => {
    try { return successResponse(res, 'Booking pricing rule retrieved.', await service.getPricingRule(req.params.id, req.query?.podId || null)); }
    catch (error) { return handlePricingError(error, res); }
  },
  create: async (req, res) => {
    try { return successResponse(res, 'Booking pricing rule created.', await service.createPricingRule(req.body, req.query?.podId || null), 201); }
    catch (error) { return handlePricingError(error, res); }
  },
  update: async (req, res) => {
    try { return successResponse(res, 'Booking pricing rule updated.', await service.updatePricingRule(req.params.id, req.body, req.query?.podId || null)); }
    catch (error) { return handlePricingError(error, res); }
  },
  activation: async (req, res) => {
    try {
      const rule = await service.setPricingRuleActivation(
        req.params.id, req.body.is_active, req.body.expected_updated_at, req.query?.podId || null,
      );
      return successResponse(res, 'Booking pricing rule activation updated.', rule);
    } catch (error) { return handlePricingError(error, res); }
  },
});

module.exports = { ...createAdminBookingPricingController(), createAdminBookingPricingController };
