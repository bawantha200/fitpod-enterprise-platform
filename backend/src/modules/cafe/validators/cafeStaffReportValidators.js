const { query } = require('express-validator');

const date = (name) => query(name)
  .matches(/^\d{4}-\d{2}-\d{2}$/).withMessage(`${name} must use YYYY-MM-DD`)
  .custom((value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }).withMessage(`${name} must be a valid calendar date`);

const reportValidators = [
  date('from'),
  date('to'),
  query('timeZone').isString().isLength({ min: 1, max: 80 }).withMessage('timeZone is required'),
  query('timeZone').custom((value) => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true; }
    catch { return false; }
  }).withMessage('timeZone must be a valid IANA time zone'),
  query('orderType').optional().isIn(['PRE_ORDER', 'WALK_IN']).withMessage('orderType must be PRE_ORDER or WALK_IN'),
];

module.exports = { reportValidators };
