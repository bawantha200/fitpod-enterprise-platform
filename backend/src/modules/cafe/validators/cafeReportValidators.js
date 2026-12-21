const { query } = require('express-validator');

const PERIOD_TYPES = ['daily', 'weekly', 'monthly', 'custom'];
const GRANULARITIES = ['hour', 'day', 'week', 'month'];
const SOURCES = ['mobile', 'walk_in'];

const reportValidators = [
  query('from').isISO8601({ strict: true }).withMessage('from must be an ISO 8601 timestamp')
    .matches(/(?:Z|[+-]\d{2}:?\d{2})$/i).withMessage('from must include a time zone'),
  query('to').isISO8601({ strict: true }).withMessage('to must be an ISO 8601 timestamp')
    .matches(/(?:Z|[+-]\d{2}:?\d{2})$/i).withMessage('to must include a time zone'),
  query('periodType').isIn(PERIOD_TYPES).withMessage('periodType is not supported'),
  query('granularity').isIn(GRANULARITIES).withMessage('granularity is not supported'),
  query('periodLabel').isString().isLength({ min: 1, max: 100 }).withMessage('periodLabel must be 100 characters or fewer'),
  query('timeZone').isString().isLength({ min: 1, max: 80 }).custom((value) => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; }
    catch { return false; }
  }).withMessage('timeZone must be a valid IANA time zone'),
  query('categoryId').optional({ nullable: true }).isUUID().withMessage('categoryId must be a valid UUID'),
  query('orderType').optional({ nullable: true }).isIn(SOURCES).withMessage('orderType must be mobile or walk_in'),
];

module.exports = { reportValidators };
