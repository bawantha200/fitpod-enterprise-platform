const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const http = require('node:http');
const express = require('express');
const { after, before, test } = require('node:test');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const databasePool = require('../src/shared/db/db');
const reportController = require('../src/modules/cafe/controllers/cafeStaffReportController');
const { createCafeStaffReportService } = require('../src/modules/cafe/services/cafeStaffReportService');
const { createCafeStaffReportRepository, PERIOD_SQL, TOP_ITEMS_SQL } = require('../src/modules/cafe/repositories/cafeStaffReportRepository');
const orderController = require('../src/modules/cafe/controllers/cafeOrderController');
const orderValidators = require('../src/modules/cafe/validators/cafeOrderValidators');
const reportValidators = require('../src/modules/cafe/validators/cafeStaffReportValidators');
const validateRequest = require('../src/shared/http/validateRequest');

const reportInput = { from: '2026-12-20', to: '2026-12-21', timeZone: 'Asia/Colombo', orderType: null };
const permissionsByToken = new Map();
let server;
let origin;
let reportQueryCount = 0;
const originalDatabaseQuery = databasePool.query;
const originalDatabaseConnect = databasePool.connect;

function tokenFor(name, permissions) {
  const token = createHash('sha256').update(name).digest('base64url');
  permissionsByToken.set(createHash('sha256').update(token, 'ascii').digest('hex'), `staff-${name}`);
  return token;
}

const reader = tokenFor('report-reader', ['operations.cafe_reports.read']);
const orderReader = tokenFor('order-reader', ['cafe.orders.read']);

const pool = {
  async query(sql, values = []) {
    const text = String(sql);
    if (text.includes('FROM public.staff_portal_sessions s JOIN public.users u')) {
      const id = permissionsByToken.get(Buffer.from(values[0]).toString('hex'));
      return { rows: id ? [{ id, name: 'Café staff' }] : [], rowCount: id ? 1 : 0 };
    }
    if (text.includes('FROM public.users u JOIN public.staff_profiles sp')) {
      const tokenUser = permissionsByToken;
      const id = [...tokenUser.values()].find((userId) => userId === values[0]);
      const permissions = id === 'staff-report-reader' ? ['operations.cafe_reports.read']
        : id === 'staff-order-reader' ? ['cafe.orders.read'] : [];
      return { rows: id ? [{ permissions }] : [], rowCount: id ? 1 : 0 };
    }
    throw new Error('Unexpected authorization query.');
  },
};

function headers(token) {
  return {
    host: new URL(origin).host,
    'x-fitpod-operational-staff': 'v1',
    ...(token ? { cookie: `__Host-fitpod-operational-staff=${token}` } : {}),
  };
}

async function request(path, token) {
  return fetch(`http://localhost:${server.address().port}${path}`, { headers: headers(token) });
}

before(async () => {
  databasePool.connect = async () => ({
    query: databasePool.query,
    release() {},
  });
  databasePool.query = async (sql) => {
    const text = String(sql);
    if (text === 'BEGIN READ ONLY' || text.startsWith('SET LOCAL statement_timeout')
      || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
    if (text.includes('COUNT(*)::integer AS orders_placed')) {
      reportQueryCount += 1;
      return { rows: [{
        orders_placed: 2, completed_orders: 1, pending_orders: 1, in_progress_orders: 0,
        rejected_orders: 0, cancelled_orders: 0, completed_sales: '850.00',
        average_completed_order_value: '850.00',
      }] };
    }
    if (text.includes('line_value_before_order_discounts')) {
      reportQueryCount += 1;
      return { rows: [] };
    }
    throw new Error('Unexpected Café report query.');
  };
  const app = express();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  origin = `http://localhost:${server.address().port}`;
  app.use('/api/staff', createOperationalStaffRouter({
    pool,
    origin,
    cafeOrderOperations: {
      controller: orderController,
      validators: orderValidators,
      validateRequest,
      reports: { controller: reportController, validators: reportValidators, validateRequest },
    },
  }));
});

after(async () => {
  databasePool.query = originalDatabaseQuery;
  databasePool.connect = originalDatabaseConnect;
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('Staff Café report route requires the operational cookie session and report permission', async () => {
  const query = new URLSearchParams({ from: reportInput.from, to: reportInput.to, timeZone: reportInput.timeZone });
  assert.equal((await request(`/api/staff/cafe/reports?${query}`)).status, 401);
  assert.equal((await request(`/api/staff/cafe/reports?${query}`, orderReader)).status, 403);
  const allowed = await request(`/api/staff/cafe/reports?${query}`, reader);
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.success, true);
  assert.equal(body.data.summary.completedSales, 850);
  assert.equal(body.data.period.timeZone, 'Asia/Colombo');
});

test('Staff Café report endpoint rejects invalid and unbounded date ranges before its handler', async () => {
  for (const query of [
    new URLSearchParams({ to: '2026-03-01', timeZone: 'UTC' }),
    new URLSearchParams({ from: '2026-02-30', to: '2026-03-01', timeZone: 'UTC' }),
    new URLSearchParams({ from: '2026-01-01', to: '2027-01-02', timeZone: 'UTC' }),
    new URLSearchParams({ from: '2026-12-20', to: '2026-12-21', timeZone: 'not/a-zone' }),
    new URLSearchParams({ from: reportInput.from, to: reportInput.to, timeZone: reportInput.timeZone, orderType: 'OTHER' }),
  ]) {
    const response = await request(`/api/staff/cafe/reports?${query}`, reader);
    assert.equal(response.status, 400);
  }
});

test('an unknown but syntactically valid Staff session is rejected before report repository queries', async () => {
  const query = new URLSearchParams({ from: reportInput.from, to: reportInput.to, timeZone: reportInput.timeZone });
  const unknownSession = createHash('sha256').update('unknown-or-expired-session').digest('base64url');
  const reportQueriesBefore = reportQueryCount;

  const response = await request(`/api/staff/cafe/reports?${query}`, unknownSession);

  assert.equal(response.status, 401);
  assert.equal(reportQueryCount, reportQueriesBefore, 'report repository must not run for an invalid session');
});

test('report repository uses saved order totals for completed sales and excludes non-completed line summaries', async () => {
  const calls = [];
  const repository = createCafeStaffReportRepository({
    async query(sql, values) {
      calls.push({ sql, values });
      return { rows: [calls.length === 1
        ? { orders_placed: 5, completed_orders: 2, pending_orders: 1, in_progress_orders: 1, rejected_orders: 1, cancelled_orders: 0, completed_sales: '1700.00', average_completed_order_value: '850.00' }
        : { item_name: 'Latte', category_name: 'Coffee', quantity: 2, line_value_before_order_discounts: '1400.00' }] };
    },
  });
  const result = await repository.getReport(reportInput);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].values, ['2026-12-20', '2026-12-21', 'Asia/Colombo', null]);
  assert.match(PERIOD_SQL, /SUM\(o\.total_amount\) FILTER \(WHERE o\.status = 'COMPLETED'\)/);
  assert.match(PERIOD_SQL, /o\.status = 'REJECTED'/);
  assert.match(PERIOD_SQL, /o\.status = 'CANCELLED'/);
  assert.match(TOP_ITEMS_SQL, /o\.status = 'COMPLETED'/);
  assert.match(TOP_ITEMS_SQL, /LIMIT 10/);
  assert.equal(result.summary.completed_sales, '1700.00');
});

test('production report repository uses a read-only transaction and bounded statement timeout', async () => {
  const statements = [];
  let released = false;
  const client = {
    async query(sql) {
      statements.push(String(sql));
      if (String(sql) === PERIOD_SQL) return { rows: [{ orders_placed: 0 }] };
      if (String(sql) === TOP_ITEMS_SQL) return { rows: [] };
      return { rows: [] };
    },
    release() { released = true; },
  };
  const repository = createCafeStaffReportRepository({ connect: async () => client });
  await repository.getReport(reportInput);
  assert.equal(statements[0], 'BEGIN READ ONLY');
  assert.equal(statements[1], "SET LOCAL statement_timeout = '10s'");
  assert.equal(statements.at(-1), 'COMMIT');
  assert.equal(released, true);
});

test('report date query includes both local calendar dates across a DST transition', async () => {
  const calls = [];
  const repository = createCafeStaffReportRepository({
    async query(sql, values) {
      calls.push({ sql: String(sql), values });
      return { rows: calls.length === 1 ? [{ orders_placed: 0 }] : [] };
    },
  });
  await repository.getReport({
    from: '2026-03-08',
    to: '2026-03-08',
    timeZone: 'America/New_York',
    orderType: null,
  });

  assert.deepEqual(calls.map((call) => call.values), [
    ['2026-03-08', '2026-03-08', 'America/New_York', null],
    ['2026-03-08', '2026-03-08', 'America/New_York', null],
  ]);
  for (const { sql } of calls) {
    assert.match(sql, /o\.created_at\s*>=\s*\(\$1::date::timestamp AT TIME ZONE \$3::text\)/);
    assert.match(sql, /o\.created_at\s*<\s*\(\(\$2::date \+ 1\)::timestamp AT TIME ZONE \$3::text\)/);
    assert.doesNotMatch(sql, /o\.created_at\s*<=/);
  }
});

test('report query failure attempts rollback and releases its acquired client', async () => {
  const reportError = new Error('report query failed');
  const statements = [];
  let released = false;
  const client = {
    async query(sql) {
      statements.push(String(sql));
      if (String(sql) === PERIOD_SQL) throw reportError;
      return { rows: [] };
    },
    release() { released = true; },
  };
  const repository = createCafeStaffReportRepository({ connect: async () => client });

  await assert.rejects(repository.getReport(reportInput), (error) => error === reportError);
  assert.ok(statements.includes('ROLLBACK'));
  assert.equal(released, true);
});

test('rollback failure preserves the original report query error and releases its acquired client', async () => {
  const reportError = new Error('report query failed');
  const statements = [];
  let released = false;
  const client = {
    async query(sql) {
      statements.push(String(sql));
      if (String(sql) === PERIOD_SQL) throw reportError;
      if (String(sql) === 'ROLLBACK') throw new Error('rollback failed');
      return { rows: [] };
    },
    release() { released = true; },
  };
  const repository = createCafeStaffReportRepository({ connect: async () => client });

  await assert.rejects(repository.getReport(reportInput), (error) => error === reportError);
  assert.ok(statements.includes('ROLLBACK'));
  assert.equal(released, true);
});

test('report service maps saved metrics and rejects invalid date range input', async () => {
  let calls = 0;
  const service = createCafeStaffReportService({
    async getReport() {
      calls += 1;
      return {
        summary: { orders_placed: 5, completed_orders: 2, pending_orders: 1, in_progress_orders: 1, rejected_orders: 1, cancelled_orders: 0, completed_sales: '1700.00', average_completed_order_value: '850.00' },
        topItems: [{ item_name: 'Latte', category_name: 'Coffee', quantity: '2', line_value_before_order_discounts: '1400.00' }],
      };
    },
  });
  const report = await service.getReport(reportInput);
  assert.equal(report.summary.ordersPlaced, 5);
  assert.equal(report.summary.completedSales, 1700);
  assert.equal(report.summary.rejectedOrders, 1);
  assert.equal(report.topItems[0].lineValueBeforeOrderDiscounts, 1400);
  await assert.rejects(() => service.getReport({ ...reportInput, from: '2025-01-01', to: '2026-01-02' }), /366 calendar days/);
  await assert.rejects(() => service.getReport({ ...reportInput, from: '2026-12-22', to: undefined }), /Report dates/);
  assert.equal(calls, 1, 'invalid inputs must be rejected before repository queries');
});

test('empty reports return zero-valued summaries and an empty item list', async () => {
  const service = createCafeStaffReportService({
    async getReport() { return { summary: null, topItems: [] }; },
  });
  const report = await service.getReport(reportInput);
  assert.equal(report.summary.ordersPlaced, 0);
  assert.equal(report.summary.completedSales, 0);
  assert.equal(report.summary.averageCompletedOrderValue, 0);
  assert.deepEqual(report.topItems, []);
});
