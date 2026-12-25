'use strict';

const { apiResponse, successResponse } = require('../../../shared/http/apiResponse');
const { validate } = require('../validators/adminBookingRulesValidators');
const service = require('../services/adminBookingRulesService');

const failures = {
  ADMIN_REQUIRED:[403,'Verified administrator access is required.'],
  PUBLICATION_DISABLED:[503,'Booking settings publication is disabled.'],
  OPTION_NOT_QUALIFIED:[422,'This setting is awaiting qualification.'],
  CHANGE_NOT_FOUND:[404,'Booking change not found.'],
  STALE_REVISION:[409,'Reload the latest settings before reviewing changes.'],
  RETRY_MISMATCH:[409,'This request identifier is already in use.'],
  BOOKING_CONFLICT:[409,'Existing reservations prevent this change.'],
  CHANGE_NOT_EDITABLE:[409,'This scheduled change cannot be edited.'],
  COMPETING_CHANGE:[409,'Another change affects this setting on the same date.'],
  LAST_ACTIVE_DURATION:[409,'Keep at least one duration active.'],
  VALIDATION_FAILED:[400,'Check the supplied booking settings.'],
  CONFIGURATION_NOT_READY:[503,'Booking configuration is unavailable.'],
  PAYLOAD_TOO_LARGE:[413,'Booking settings request is too large.'],
  JSON_REQUIRED:[415,'Send booking settings as JSON.'],
};
const invalid = new Set(['INVALID_CONFIGURATION','INVALID_PERIOD','INVALID_VISIBILITY','FUTURE_ONLY',
  'EXCEPTION_BEFORE_ACTIVATION','DUPLICATE_DURATION','DURATION_ID_REUSED','DUPLICATE_REVISION',
  'MISSING_EXCEPTION','PAST_WORKOUT']);

function failure(res, code, details = {}) {
  const [status,message] = failures[code];
  return res.status(status).json(apiResponse(false,message,{code,...details}));
}

function handle(pool,action) {
  return async (req,res) => {
    try {
      const input = validate(action,req);
      const result = await service.execute(pool,action,input,req.user);
      return successResponse(res,'Booking settings request processed.',result);
    } catch (error) {
      if (error.code === 'BOOKING_CONFLICT') return failure(res,error.code,service.summarize(error.report));
      if (Object.hasOwn(failures,error.code)) return failure(res,error.code);
      if (invalid.has(error.code) && (req.method !== 'GET' || error.code === 'PAST_WORKOUT')) {
        return failure(res,'VALIDATION_FAILED');
      }
      return failure(res,'CONFIGURATION_NOT_READY');
    }
  };
}

module.exports = { handle, failure };
