const { body, param } = require('express-validator');

const promotionIdValidator = param('promotionId').isUUID().withMessage('promotionId must be a valid UUID');
const zonedInstant = (field) => body(field)
  .isISO8601({ strict: true }).withMessage(`${field} must be an ISO 8601 timestamp`)
  .matches(/(?:Z|[+-]\d{2}:?\d{2})$/i).withMessage(`${field} must include a time zone`);

const promotionBodyValidators = [
  body('name').isString().trim().notEmpty().isLength({ max: 160 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  body('promoCode').optional({ nullable: true }).isString().trim().isLength({ max: 80 }),
  body('discountType').isIn(['percentage', 'fixed_amount']),
  body('discountValue').isDecimal({ decimal_digits: '0,2' }).custom((value) => Number(value) > 0),
  body('eligibilityScope').isIn(['all_items', 'selected_targets']),
  body('audienceType').isIn(['all_customers', 'selected_customers']),
  zonedInstant('startsAt'),
  zonedInstant('endsAt'),
  body('timezoneName').isString().trim().notEmpty().isLength({ max: 100 }),
  body('maxRedemptions').optional({ nullable: true }).isInt({ min: 1 }),
  body('perCustomerLimit').optional({ nullable: true }).isInt({ min: 1 }),
  body('isActive').optional().isBoolean({ strict: true }),
  body('productIds').optional().isArray({ max: 500 }),
  body('productIds.*').optional().isUUID(),
  body('categoryIds').optional().isArray({ max: 200 }),
  body('categoryIds.*').optional().isUUID(),
  body('customerIds').optional().isArray({ max: 10000 }),
  body('customerIds.*').optional().isUUID(),
];

const activeValidator = [
  promotionIdValidator,
  body('isActive').isBoolean({ strict: true }).withMessage('isActive must be a boolean'),
];

module.exports = { promotionIdValidator, promotionBodyValidators, activeValidator };
