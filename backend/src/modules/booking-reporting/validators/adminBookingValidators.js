const { checkExact, param, query } = require('express-validator');
const { MAX_EXPORT_DAYS } = require('../services/adminBookingExportService');
const { getAdminCalendarRange } = require('../services/adminBookingCalendarService');

const optionalString = (field) => query(field).optional().isString()
  .withMessage(field + ' must be a single string.').bail();

const choice = (field, values) => optionalString(field).isIn(values)
  .withMessage(field + ' must be one of ' + values.join(', ') + '.');

const podId = () => optionalString('podId').isUUID().withMessage('podId must be a valid UUID.');

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const calendarDate = (field, required = false) =>
  (required ? query(field).isString().withMessage(field + ' is required as a single string.').bail() : optionalString(field))
    .custom(isCalendarDate).withMessage(field + ' must be a valid date in YYYY-MM-DD format.').bail();

const summaryQueryValidators = [podId()];

const reservationsQueryValidators = [
  podId(),
  optionalString('q').trim().isLength({ max: 200 }).withMessage('q must be at most 200 characters.')
    .bail().custom((value) => !value.includes('\0')).withMessage('q cannot contain a null character.'),
  choice('dateType', ['createdAt', 'sessionStart']),
  calendarDate('from'),
  calendarDate('to').custom((to, { req }) => !isCalendarDate(req.query.from) || to >= req.query.from)
    .withMessage('to must be on or after from.'),
  choice('status', ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED']),
  choice('bookingType', ['SOLO', 'SHARED']),
  choice('paymentStatus', ['PENDING', 'PARTIAL', 'COMPLETED', 'FAILED']),
  choice('paymentOutcome', ['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'EXPIRED']),
  choice('paymentMethod', ['WALLET', 'PAYHERE']),
  choice('sort', ['createdAt', 'sessionStart', 'totalAmount']),
  choice('direction', ['asc', 'desc']),
  optionalString('page').isInt({ min: 1, max: Math.floor(Number.MAX_SAFE_INTEGER / 50) })
    .withMessage('page must be a positive integer within the supported range.').bail().toInt(),
  choice('pageSize', ['10', '25', '50']).bail().toInt(),
];

const bookingDetailsValidators = [param('bookingId').isUUID().withMessage('bookingId must be a valid UUID.')];

const calendarQueryValidators = [
  query('podId').isString().bail().isUUID().withMessage('podId must be a valid UUID.'),
  query('date').isString().bail().custom((date, { req }) => {
    getAdminCalendarRange(date, req.query.view);
    return true;
  }),
  choice('view', ['day', 'week']),
];

const exportQueryValidators = checkExact([
  query('dateType').isString().bail().isIn(['createdAt', 'sessionStart'])
    .withMessage('dateType must be createdAt or sessionStart.'),
  calendarDate('from', true),
  calendarDate('to', true).custom((to, { req }) => {
    const from = req.query.from;
    if (!isCalendarDate(from)) return true;
    if (to < from) throw new Error('to must be on or after from.');
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (days > MAX_EXPORT_DAYS) throw new Error(`The export date range may contain at most ${MAX_EXPORT_DAYS} calendar days.`);
    return true;
  }),
], { locations: ['query'], message: 'Only dateType, from, and to are supported for booking exports.' });

const dashboardRange = () => [
  calendarDate('from', true).custom(from => from >= '2000-01-01'),
  calendarDate('to', true).custom((to, { req }) => {
    const from = req.query.from;
    if (!isCalendarDate(from)) return true;
    return to >= from && to <= '9998-12-31' && (Date.parse(to) - Date.parse(from)) / 86_400_000 < 90;
  }).withMessage('Choose a reporting period of up to 90 calendar days.'),
];
const dashboardQueryValidators = checkExact(dashboardRange(), { locations: ['query'] });
const dashboardRecentQueryValidators = checkExact([
  ...dashboardRange(), choice('status', ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED']),
], { locations: ['query'] });

module.exports = {
  summaryQueryValidators, reservationsQueryValidators, bookingDetailsValidators, calendarQueryValidators, exportQueryValidators,
  dashboardQueryValidators, dashboardRecentQueryValidators,
};
