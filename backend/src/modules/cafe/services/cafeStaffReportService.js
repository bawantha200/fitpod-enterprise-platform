const { createCafeStaffReportRepository } = require('../repositories/cafeStaffReportRepository');

function fail(message) {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateInput(input) {
  if (!isIsoDate(input.from) || !isIsoDate(input.to)) fail('Report dates must use YYYY-MM-DD.');
  const from = Date.parse(`${input.from}T00:00:00.000Z`);
  const to = Date.parse(`${input.to}T00:00:00.000Z`);
  const days = Math.floor((to - from) / 86_400_000) + 1;
  if (days < 1) fail('The report end date must not be before its start date.');
  if (days > 366) fail('Report ranges cannot exceed 366 calendar days.');
  if (typeof input.timeZone !== 'string' || input.timeZone.length > 80) fail('A valid IANA time zone is required.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone }); }
  catch { fail('A valid IANA time zone is required.'); }
  if (input.orderType != null && !['PRE_ORDER', 'WALK_IN'].includes(input.orderType)) {
    fail('orderType must be PRE_ORDER or WALK_IN.');
  }
}

const numeric = (value) => Number(value || 0);

function createCafeStaffReportService(repository = createCafeStaffReportRepository()) {
  return {
    async getReport(input) {
      validateInput(input);
      const result = await repository.getReport(input);
      const raw = result.summary || {};
      return {
        period: { from: input.from, to: input.to, timeZone: input.timeZone },
        filters: { orderType: input.orderType || 'all' },
        generatedAt: new Date().toISOString(),
        summary: {
          ordersPlaced: numeric(raw.orders_placed),
          completedOrders: numeric(raw.completed_orders),
          pendingOrders: numeric(raw.pending_orders),
          inProgressOrders: numeric(raw.in_progress_orders),
          rejectedOrders: numeric(raw.rejected_orders),
          cancelledOrders: numeric(raw.cancelled_orders),
          completedSales: numeric(raw.completed_sales),
          averageCompletedOrderValue: numeric(raw.average_completed_order_value),
        },
        topItems: result.topItems.map((row) => ({
          name: row.item_name,
          category: row.category_name,
          quantity: numeric(row.quantity),
          lineValueBeforeOrderDiscounts: numeric(row.line_value_before_order_discounts),
        })),
      };
    },
  };
}

const service = createCafeStaffReportService();
module.exports = { ...service, createCafeStaffReportService, validateInput };
