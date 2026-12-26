'use strict';

const { successResponse } = require('../../../shared/http/apiResponse');
const { createPodBookingConfigurationService } = require('../services/podBookingConfigurationService');

const createPodBookingConfigurationController = (service = createPodBookingConfigurationService()) => ({
  get: async (req, res, next) => { try { return successResponse(res, 'Pod booking configuration retrieved.', await service.get(req.params.podId)); } catch (error) { return next(error); } },
  update: async (req, res, next) => { try { return successResponse(res, 'Pod booking configuration updated.', await service.update(req.params.podId, { ...req.body, actor: req.user })); } catch (error) { return next(error); } },
});

module.exports = { createPodBookingConfigurationController };
