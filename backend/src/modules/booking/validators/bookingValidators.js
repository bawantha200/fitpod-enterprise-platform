const { query, body } = require('express-validator');

const availabilityQueryValidators = [
  query('date')
    .trim()
    .notEmpty()
    .withMessage('Date is required.')
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date must use YYYY-MM-DD format.'),
  query('podId')
    .trim()
    .notEmpty()
    .withMessage('podId is required.')
    .isUUID()
    .withMessage('podId must be a valid UUID.'),
  query('durationId')
    .trim()
    .notEmpty()
    .withMessage('durationId is required.')
    .isUUID()
    .withMessage('durationId must be a valid UUID.'),
];

const createBookingValidators = [
  body('podId').trim().notEmpty().withMessage('podId is required.').isUUID().withMessage('podId must be a valid UUID.'),
  body('durationId').trim().notEmpty().withMessage('durationId is required.').isUUID().withMessage('durationId must be a valid UUID.'),
  body('bookingType')
    .equals('SOLO')
    .withMessage('Only SOLO bookings are allowed here. Use POST /api/group-bookings for SHARED bookings.'),
  body('startTime')
    .isString().withMessage('startTime is required.')
    .matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/)
    .withMessage('startTime must be an ISO timestamp with a timezone.'),
];

module.exports = { availabilityQueryValidators, createBookingValidators };
