const { body, param } = require('express-validator');

const uuid = (field) => body(field)
  .isUUID()
  .withMessage(`${field} must be a valid UUID.`);

const createGroupBookingValidators = [
  uuid('podId'),
  uuid('durationId'),
  body('startTime')
    .isString()
    .withMessage('startTime is required.')
    .matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/)
    .withMessage('startTime must be an ISO timestamp with a timezone.'),
  body('inviteeCustomerProfileIds')
    .isArray({ min: 1 })
    .withMessage('At least one invitee is required.'),
  body('inviteeCustomerProfileIds.*')
    .isUUID()
    .withMessage('Each invitee customer profile ID must be a valid UUID.'),
];

const bookingIdValidator = [
  param('bookingId').isUUID().withMessage('bookingId must be a valid UUID.'),
];

const invitationResponseValidators = [
  ...bookingIdValidator,
  body('response')
    .isIn(['ACCEPTED', 'DECLINED'])
    .withMessage('response must be ACCEPTED or DECLINED.'),
];

module.exports = {
  createGroupBookingValidators,
  bookingIdValidator,
  invitationResponseValidators,
};
