const { body, param, query } = require('express-validator');
const { ORDER_STATUSES } = require('../services/cafeOrderService');

const uuidParam = (name) => param(name).isUUID().withMessage(`${name} must be a valid UUID`);
const zonedInstant = (chain, field) => chain
  .isISO8601({ strict: true }).withMessage(`${field} must be an ISO 8601 timestamp`)
  .matches(/(?:Z|[+-]\d{2}:?\d{2})$/i).withMessage(`${field} must include a time zone`);
const orderItems = [
  body('items').isArray({ min: 1, max: 50 }).withMessage('At least one order item is required'),
  body('items.*.menuItemId').isUUID().withMessage('menuItemId must be a valid UUID'),
  body('items.*.quantity').isInt({ min: 1, max: 20 }).withMessage('quantity must be between 1 and 20'),
];

const optionalOrderFields = [
  body('notes').optional({ nullable: true }).isString().isLength({ max: 200 }).withMessage('notes must be 200 characters or fewer'),
  zonedInstant(body('pickupAt').optional({ nullable: true }), 'pickupAt'),
];
const optionalPromotionFields = [
  body('promoCode').optional({ nullable: true }).isString().trim().isLength({ max: 80 })
    .withMessage('promoCode must be a string of 80 characters or fewer'),
  body('promotionId').optional({ nullable: true }).isUUID()
    .withMessage('promotionId must be a valid UUID'),
];

const customerOrderValidators = [
  ...orderItems,
  ...optionalOrderFields,
  ...optionalPromotionFields,
  body('note').optional({ nullable: true }).isString().isLength({ max: 200 }).withMessage('note must be 200 characters or fewer'),
  body('pickupAt').exists({checkFalsy:true}).withMessage('Choose a pickup time'),
  body('checkoutKey').isString().matches(/^[a-zA-Z0-9_-]{16,80}$/).withMessage('Invalid checkout identifier'),
  body('paymentMethod').isIn(['wallet', 'online']).withMessage('paymentMethod must be wallet or online'),
];

const walkInOrderValidators = [
  ...orderItems,
  ...optionalPromotionFields,
  body('customerName').isString().trim().notEmpty().isLength({ max: 40 }).withMessage('customerName is required and must be 40 characters or fewer'),
  body('customerPhone').optional({ nullable: true }).isString().isLength({ max: 30 }).withMessage('customerPhone must be 30 characters or fewer'),
  ...optionalOrderFields,
];

const orderIdValidator = uuidParam('orderId');
const updateStatusValidators = [
  orderIdValidator,
  body('status').isIn(ORDER_STATUSES).withMessage('status is not supported'),
  body('note').optional({ nullable: true }).isString().isLength({ max: 200 }).withMessage('note must be 200 characters or fewer'),
];

const staffListValidators = [
  query('bucket').optional().isIn(['incoming', 'history', 'legacy']).withMessage('Invalid order bucket'),
  query('status').optional().isIn(ORDER_STATUSES).withMessage('status is not supported'),
  query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit must be between 1 and 200'),
  query('offset').optional().isInt({ min: 0 }).withMessage('offset must be zero or greater'),
];

const adminListValidators = [
  query('status').optional().isIn(ORDER_STATUSES).withMessage('status is not supported'),
  query('orderType').optional().isIn(['mobile', 'walk_in']).withMessage('orderType must be mobile or walk_in'),
  zonedInstant(query('from').optional(), 'from'),
  zonedInstant(query('to').optional(), 'to'),
  query('limit').optional().isInt({ min: 1, max: 500 }).withMessage('limit must be between 1 and 500'),
  query('offset').optional().isInt({ min: 0 }).withMessage('offset must be zero or greater'),
];

module.exports = {
  customerOrderValidators,
  walkInOrderValidators,
  orderIdValidator,
  updateStatusValidators,
  staffListValidators,
  adminListValidators,
};
