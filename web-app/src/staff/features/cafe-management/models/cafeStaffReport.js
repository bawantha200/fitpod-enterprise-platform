const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const INVALID_REPORT_MESSAGE = 'The Café report response was invalid. Please retry.';
const SUMMARY_COUNT_FIELDS = [
  'ordersPlaced', 'completedOrders', 'pendingOrders', 'inProgressOrders', 'rejectedOrders', 'cancelledOrders',
];
const SUMMARY_AMOUNT_FIELDS = ['completedSales', 'averageCompletedOrderValue'];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getCafeReportResponseError(report) {
  if (!isRecord(report) || !isRecord(report.period) || !isRecord(report.filters)
    || !isRecord(report.summary) || !Array.isArray(report.topItems)) return INVALID_REPORT_MESSAGE;

  const { from, to, timeZone } = report.period;
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to) || typeof timeZone !== 'string' || !timeZone) {
    return INVALID_REPORT_MESSAGE;
  }
  try { new Intl.DateTimeFormat('en-US', { timeZone }); }
  catch { return INVALID_REPORT_MESSAGE; }

  if (typeof report.generatedAt !== 'string' || !Number.isFinite(Date.parse(report.generatedAt))) {
    return INVALID_REPORT_MESSAGE;
  }
  if (!['all', 'PRE_ORDER', 'WALK_IN'].includes(report.filters.orderType)) return INVALID_REPORT_MESSAGE;

  for (const field of SUMMARY_COUNT_FIELDS) {
    if (!Number.isInteger(report.summary[field]) || report.summary[field] < 0) return INVALID_REPORT_MESSAGE;
  }
  for (const field of SUMMARY_AMOUNT_FIELDS) {
    if (typeof report.summary[field] !== 'number' || !Number.isFinite(report.summary[field]) || report.summary[field] < 0) {
      return INVALID_REPORT_MESSAGE;
    }
  }

  for (const item of report.topItems) {
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim()
      || typeof item.category !== 'string' || !item.category.trim()
      || !Number.isInteger(item.quantity) || item.quantity <= 0
      || typeof item.lineValueBeforeOrderDiscounts !== 'number'
      || !Number.isFinite(item.lineValueBeforeOrderDiscounts) || item.lineValueBeforeOrderDiscounts < 0) {
      return INVALID_REPORT_MESSAGE;
    }
  }
  return '';
}

export function validateCafeReportDates(from, to) {
  if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to)) return 'Choose valid start and end dates.';
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== from
    || !Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== to) return 'Choose valid calendar dates.';
  const days = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days < 1) return 'The end date must not be before the start date.';
  if (days > 366) return 'Choose a date range of 366 days or fewer.';
  return '';
}

export function getCafeReportViewState({ available, loading, error, report }) {
  if (!available) return 'unavailable';
  if (loading) return 'loading';
  if (error) return 'error';
  if (report && getCafeReportResponseError(report)) return 'error';
  if (!report) return 'loading';
  if (!report || report.summary.ordersPlaced === 0) return 'empty';
  return 'ready';
}

function csvCell(value) {
  const text = String(value ?? '');
  const guarded = /^\s*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function buildCafeReportCsv(report) {
  const validationError = getCafeReportResponseError(report);
  if (validationError) throw new Error(validationError);
  const rows = [
    ['Section', 'Metric', 'Value', 'Notes'],
    ['Summary', 'Orders placed', report.summary.ordersPlaced, 'All order statuses'],
    ['Summary', 'Completed orders', report.summary.completedOrders, 'Status is COMPLETED'],
    ['Summary', 'Pending orders', report.summary.pendingOrders, 'Status is PENDING'],
    ['Summary', 'In-progress orders', report.summary.inProgressOrders, 'Statuses ACCEPTED, PREPARING, READY'],
    ['Summary', 'Rejected orders', report.summary.rejectedOrders, 'Status is REJECTED'],
    ['Summary', 'Cancelled orders', report.summary.cancelledOrders, 'Status is CANCELLED'],
    ['Summary', 'Completed sales', report.summary.completedSales, 'Saved order totals; not payment settlement data'],
    ['Summary', 'Average completed order value', report.summary.averageCompletedOrderValue, 'Completed order totals divided by completed orders'],
    ['Items', 'Item', 'Quantity', 'Line value before order discounts'],
    ...report.topItems.map((item) => ['Items', `${item.name} (${item.category})`, item.quantity, item.lineValueBeforeOrderDiscounts]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function downloadCafeReportCsv(report) {
  const blob = new Blob([buildCafeReportCsv(report)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fitpod-cafe-staff-report-${report.period.from}-to-${report.period.to}.csv`;
  document.body.appendChild(link);
  try { link.click(); }
  finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
