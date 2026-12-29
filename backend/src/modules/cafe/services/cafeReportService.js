const repository = require('../repositories/cafeReportRepository');

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ORDER_SOURCES = ['mobile', 'walk_in'];
const SOURCE_LABELS = { mobile: 'Online pre-order', walk_in: 'Walk-in' };

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function localParts(value, timeZone) {
  // SQL bucket_start values are timezone-free local timestamps. API request
  // values are ISO instants and must be converted through the selected zone.
  const localTimestamp = typeof value === 'string'
    && /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (localTimestamp) {
    return {
      year: Number(localTimestamp[1]), month: Number(localTimestamp[2]), day: Number(localTimestamp[3]),
      hour: Number(localTimestamp[4]), minute: Number(localTimestamp[5]), second: Number(localTimestamp[6]),
    };
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const result = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return {
    year: Number(result.year), month: Number(result.month), day: Number(result.day),
    hour: Number(result.hour), minute: Number(result.minute), second: Number(result.second),
  };
}

const localDate = ({ year, month, day }) => new Date(Date.UTC(year, month - 1, day));
const dateKey = (date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
const monthKey = (date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
const plusDays = (date, days) => new Date(date.getTime() + days * 86_400_000);
const formatShort = (date) => `${date.getUTCDate()} ${MONTH_SHORT[date.getUTCMonth()]}`;
const formatWithYear = (date) => `${formatShort(date)} ${date.getUTCFullYear()}`;
const formatHour = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
const weekStart = (date) => plusDays(date, -((date.getUTCDay() + 6) % 7));
const number = (value) => Number(value || 0);

function rowBucketKey(row, granularity, timeZone) {
  if (granularity === 'hour') return localParts(row.bucket_start, timeZone).hour;
  const local = localParts(row.bucket_start, timeZone);
  const date = localDate(local);
  if (granularity === 'day') return dateKey(date);
  if (granularity === 'week') return dateKey(weekStart(date));
  return monthKey(date);
}

function createTrend({ rows, periodType, granularity, from, to, timeZone }) {
  const values = new Map(rows.map((row) => [rowBucketKey(row, granularity, timeZone), row]));
  if (granularity === 'hour') {
    const observedHours = rows.map((row) => Number(localParts(row.bucket_start, timeZone).hour));
    const first = Math.min(6, ...observedHours);
    const last = Math.max(21, ...observedHours);
    return Array.from({ length: last - first + 1 }, (_, index) => {
      const hour = first + index;
      const row = values.get(hour);
      const label = formatHour(hour);
      return { label, fullLabel: label, sales: number(row?.sales), orders: number(row?.orders) };
    });
  }

  const start = localDate(localParts(from, timeZone));
  const end = localDate(localParts(to, timeZone));
  let cursor;
  let advance;
  const entries = [];
  if (granularity === 'day') {
    cursor = start;
    advance = (value) => plusDays(value, 1);
    while (cursor < end) {
      const row = values.get(dateKey(cursor));
      const dayName = DAY_SHORT[cursor.getUTCDay()];
      const dateLabel = formatShort(cursor);
      const label = periodType === 'weekly' ? `${dayName} ${cursor.getUTCDate()}`
        : periodType === 'monthly' ? String(cursor.getUTCDate()) : dateLabel;
      entries.push({ label, fullLabel: `${dayName}, ${formatWithYear(cursor)}`, sales: number(row?.sales), orders: number(row?.orders) });
      cursor = advance(cursor);
    }
  } else if (granularity === 'week') {
    cursor = weekStart(start);
    advance = (value) => plusDays(value, 7);
    while (cursor < end) {
      const row = values.get(dateKey(cursor));
      entries.push({ label: formatShort(cursor), fullLabel: `Week of ${formatWithYear(cursor)}`, sales: number(row?.sales), orders: number(row?.orders) });
      cursor = advance(cursor);
    }
  } else {
    cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    while (cursor < endMonth) {
      const row = values.get(monthKey(cursor));
      const month = MONTH_SHORT[cursor.getUTCMonth()];
      entries.push({ label: `${month} ${String(cursor.getUTCFullYear()).slice(-2)}`, fullLabel: `${month} ${cursor.getUTCFullYear()}`, sales: number(row?.sales), orders: number(row?.orders) });
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    }
  }
  return entries;
}

function validateInput(input) {
  const start = new Date(input.from);
  const end = new Date(input.to);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) fail('to must be after from.');
  let supportedZone = true;
  try { new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone }); } catch { supportedZone = false; }
  if (!supportedZone) fail('timeZone must be a valid IANA time zone.');
  const startLocal = localDate(localParts(input.from, input.timeZone));
  const startParts = localParts(input.from, input.timeZone);
  const endParts = localParts(input.to, input.timeZone);
  const endLocal = localDate(endParts);
  const localDays = (endLocal.getTime() - startLocal.getTime()) / 86_400_000;
  if (localDays < 1 || localDays > 366) fail('Report periods must cover between 1 and 366 local calendar days.');
  const isMidnight = (parts) => parts.hour === 0 && parts.minute === 0 && parts.second === 0;
  if (!isMidnight(startParts) || !isMidnight(endParts)
    || start.getUTCMilliseconds() !== 0 || end.getUTCMilliseconds() !== 0) {
    fail('Report period boundaries must be local midnight in the selected time zone.');
  }
  if (input.periodType === 'daily' && localDays !== 1) fail('A daily report must cover exactly one local calendar day.');
  if (input.periodType === 'weekly' && localDays !== 7) fail('A weekly report must cover exactly seven local calendar days.');
  if (input.periodType === 'monthly'
    && (startParts.day !== 1 || endParts.day !== 1
      || endParts.year * 12 + endParts.month !== startParts.year * 12 + startParts.month + 1)) {
    fail('A monthly report must cover one complete local calendar month.');
  }
  const expected = input.periodType === 'daily' ? 'hour'
    : input.periodType === 'weekly' || input.periodType === 'monthly' ? 'day'
      : localDays <= 31 ? 'day' : localDays <= 180 ? 'week' : 'month';
  if (input.granularity !== expected) fail('granularity does not match the selected report period.');
}

async function getReport(input) {
  validateInput(input);
  const result = await repository.getReport(input);
  const categoryName = input.categoryId ? await repository.getCategoryName(input.categoryId) : null;
  if (input.categoryId && !categoryName) fail('The selected report category was not found.', 404);

  const raw = result.summary || {};
  const summary = {
    ordersPlaced: number(raw.orders_placed),
    completedOrders: number(raw.completed_orders),
    pendingOrders: number(raw.pending_orders),
    inProgressOrders: number(raw.in_progress_orders),
    rejectedOrders: number(raw.rejected_orders),
    cancelledOrders: number(raw.cancelled_orders),
    sales: number(raw.sales),
    pendingSales: number(raw.pending_sales),
    itemsSold: number(raw.items_sold),
    averageOrderValue: number(raw.average_order_value),
  };
  const statusBreakdown = [
    { key: 'completed', label: 'Completed', count: summary.completedOrders },
    { key: 'in_progress', label: 'In progress', count: summary.inProgressOrders },
    { key: 'rejected', label: 'Rejected', count: summary.rejectedOrders },
    { key: 'cancelled', label: 'Cancelled', count: summary.cancelledOrders },
  ];
  const sourceRows = new Map(result.sources.map((row) => [row.key, row]));
  const sourceBreakdown = ORDER_SOURCES.map((source) => ({
    key: source, label: SOURCE_LABELS[source], orders: number(sourceRows.get(source)?.orders), sales: number(sourceRows.get(source)?.sales),
  }));
  const hoursByNumber = new Map(result.hours.map((row) => [Number(row.hour), number(row.orders)]));
  const firstHour = Math.min(6, ...hoursByNumber.keys());
  const lastHour = Math.max(21, ...hoursByNumber.keys());
  const hourBreakdown = Array.from({ length: lastHour - firstHour + 1 }, (_, index) => {
    const hour = firstHour + index;
    return { hour, label: formatHour(hour), orders: hoursByNumber.get(hour) || 0 };
  });

  return {
    period: { type: input.periodType, label: input.periodLabel, granularity: input.granularity, start: input.from, end: input.to },
    filters: { categoryName: categoryName || 'All categories', sourceLabel: input.orderType ? SOURCE_LABELS[input.orderType] : 'All order types' },
    generatedAt: new Date().toISOString(),
    summary,
    trend: createTrend({ rows: result.trend, periodType: input.periodType, granularity: input.granularity, from: input.from, to: input.to, timeZone: input.timeZone }),
    statusBreakdown,
    categoryBreakdown: result.categories.map((row) => ({ name: row.name, sales: number(row.sales), quantity: number(row.quantity) })),
    topItems: result.topItems.map((row) => ({ name: row.name, quantity: number(row.quantity), sales: number(row.sales) })),
    sourceBreakdown,
    hourBreakdown,
    orders: result.orders.map((row) => ({
      orderNumber: String(row.order_number), placedAt: row.placed_at, customerName: row.customer_name,
      sourceLabel: row.source_label, paymentMethod: row.payment_method,
      statusLabel: [row.status_label, row.payment_method === 'wallet' ? 'FitPod Wallet' : row.payment_method === 'online' ? 'PayHere' : null, row.payment_status].filter(Boolean).join(' · '),
      paymentStatus: row.payment_status, paymentReference: row.payment_reference, refundedAt: row.refunded_at,
      itemsText: row.items_text, amount: number(row.amount),
    })),
  };
}

module.exports = { getReport, createTrend, validateInput };
