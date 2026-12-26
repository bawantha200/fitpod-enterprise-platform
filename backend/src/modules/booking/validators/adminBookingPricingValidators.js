const { body, param, query, validationResult } = require('express-validator');

const editableFields = ['rule_name', 'start_time', 'end_time', 'price_per_hour', 'applicable_days'];
const isValidConcurrencyTimestamp = (value) => {
  const match = typeof value === 'string'
    ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{6})Z$/.exec(value)
    : null;
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= daysInMonth[month - 1];
};

const rejectUnknownFields = (allowedFields) => (req, res, next) => {
  const payload = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return res.status(400).json({
      success: false, message: 'Request body must be an object.', code: 'VALIDATION_FAILED',
    });
  }
  const unknown = Object.keys(payload).filter((field) => !allowedFields.includes(field));
  if (unknown.length) {
    return res.status(400).json({
      success: false,
      message: 'Request contains unsupported pricing fields.',
      code: 'VALIDATION_FAILED',
      errors: unknown.map((field) => ({ field, message: 'This field cannot be changed.' })),
    });
  }
  return next();
};

const validatePricingRequest = (req, res, next) => {
  const errors = validationResult(req).array().map((error) => ({ field: error.path, message: error.msg }));
  if (errors.length) {
    return res.status(400).json({
      success: false, message: 'Pricing request validation failed.', code: 'VALIDATION_FAILED', errors,
    });
  }
  return next();
};

const validatePricingRuleId = [param('id').isUUID().withMessage('id must be a valid UUID.')];
const validatePricingPodQuery = [query('podId').optional().isUUID().withMessage('podId must be a valid UUID.')];

const validateRuleFields = ({ requireAll }) => {
  const field = (name) => {
    const chain = body(name);
    if (!requireAll) chain.optional();
    return chain;
  };
  return [
  field('rule_name')
    .bail().isString().withMessage('Rule name must be a string.')
    .bail().trim().notEmpty().withMessage('Rule name is required.')
    .bail().isLength({ max: 100 }).withMessage('Rule name must be 100 characters or fewer.'),
  field('price_per_hour')
    .bail().isString().withMessage('Hourly price must be a decimal string.')
    .bail().matches(/^\d{1,8}(?:\.\d{1,2})?$/).withMessage('Hourly price must be a positive decimal with at most two decimal places and no greater than 99999999.99.')
    .bail().custom((value) => {
      const [whole, fraction = ''] = value.split('.');
      const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0') || '0');
      return cents > 0n && cents <= 9999999999n;
    }).withMessage('Hourly price must be greater than zero and no greater than 99999999.99.'),
  field('start_time')
    .bail().isString().withMessage('Start time must be a string.')
    .bail().matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('Start time must use 24-hour HH:mm format.'),
  field('end_time')
    .bail().isString().withMessage('End time must be a string.')
    .bail().matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('End time must use 24-hour HH:mm format.'),
  field('applicable_days')
    .bail().isArray({ min: 1 }).withMessage('Select at least one applicable weekday.')
    .bail().custom((days) => days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6))
    .withMessage('Applicable weekdays must be unique integers from 0 through 6.')
    .bail().custom((days) => new Set(days).size === days.length)
    .withMessage('Applicable weekdays must not contain duplicates.'),
  ];
};

const validateCreatePricingRule = [
  ...validateRuleFields({ requireAll: true }),
];

const validateUpdatePricingRule = [
  body('expected_updated_at').exists().withMessage('expected_updated_at is required.')
    .bail().isString().withMessage('expected_updated_at must be a timestamp string.')
    .bail().custom(isValidConcurrencyTimestamp).withMessage('expected_updated_at must be a valid six-digit UTC timestamp preserving database precision.'),
  body().custom((value) => Object.keys(value || {}).some((field) => editableFields.includes(field)))
    .withMessage('At least one permitted pricing field is required.'),
  ...validateRuleFields({ requireAll: false }),
];

const validatePricingActivation = [
  body('expected_updated_at').exists().withMessage('expected_updated_at is required.')
    .bail().isString().withMessage('expected_updated_at must be a timestamp string.')
    .bail().custom(isValidConcurrencyTimestamp).withMessage('expected_updated_at must be a valid six-digit UTC timestamp preserving database precision.'),
  body('is_active').exists().withMessage('is_active is required.')
    .bail().isBoolean({ strict: true }).withMessage('is_active must be a boolean.'),
];

module.exports = {
  editableFields,
  validatePricingRequest,
  rejectUnknownFields,
  validatePricingRuleId,
  validatePricingPodQuery,
  validateCreatePricingRule,
  validateUpdatePricingRule,
  validatePricingActivation,
  isValidConcurrencyTimestamp,
};
