const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const pool = require('../src/shared/db/db');
const cafeRoutes = require('../src/modules/cafe/routes/cafeRoutes');
const { NOW, ADMIN_ID, KEY, compact, identity } = require('./staffQualificationSupport.cjs');
const { REPORT_CTES, SUMMARY_SQL, TREND_SQL, HOUR_SQL, CATEGORY_SQL, TOP_ITEMS_SQL, SOURCE_SQL, ORDER_ROWS_SQL } = require('../src/modules/cafe/repositories/cafeReportRepository');

const CATEGORY_ID = 'cafe0000-0000-4000-8000-000000000001';
const originals = { query: pool.query };
const calls = [];
let server;
let baseUrl;

function pgResult(rows = []) { return { rows, rowCount: rows.length }; }

const cafe = require('../src/modules/cafe/repositories/cafePool');
const originalCafe = { query: cafe.query, connect: cafe.connect };
after(() => Object.assign(cafe, originalCafe));

before(async () => {
  // Authentication uses the shared pool. Route the separate Cafe adapter to
  // this suite's SQL fixtures only, without opening a database connection.
  cafe.query = (...args) => pool.query(...args);
  cafe.connect = (...args) => pool.connect(...args);
  pool.query = async (sql, values = []) => {
    const statement = String(sql);
    calls.push({ statement, values });
    if (statement.includes('FROM public.revoked_auth_sessions')) return pgResult([{ revoked: false }]);
    if (statement.includes('FROM public.users AS u')) return pgResult([identity(ADMIN_ID, 'ADMIN')]);
    if (statement.includes('SELECT name FROM public.cafe_categories')) return pgResult([{ name: 'Smoothies' }]);
    if (statement === SUMMARY_SQL) return pgResult([{
      orders_placed: 4, completed_orders: 1, pending_orders: 1, in_progress_orders: 2,
      rejected_orders: 1, cancelled_orders: 0, sales: '500.00', pending_sales: '300.00',
      items_sold: 2, average_order_value: '500',
    }]);
    if (statement === TREND_SQL) return pgResult([{ bucket_start: '2026-12-15 09:00:00', sales: '500.00', orders: 4 }]);
    if (statement === HOUR_SQL) return pgResult([{ hour: 9, orders: 4 }]);
    if (statement === CATEGORY_SQL) return pgResult([{ name: 'Smoothies', sales: '500.00', quantity: 2 }]);
    if (statement === TOP_ITEMS_SQL) return pgResult([{ name: 'Protein shake', quantity: 2, sales: '500.00' }]);
    if (statement === SOURCE_SQL) return pgResult([{ key: 'mobile', orders: 4, sales: '500.00' }]);
    if (statement === ORDER_ROWS_SQL) return pgResult([{
      order_number: '701', placed_at: new Date('2026-12-15T09:00:00.000Z'), customer_name: 'Ada',
      source_label: 'Online pre-order', status_label: 'Completed', items_text: '2 x Protein shake', amount: '500.00',
    }]);
    throw new Error(`Unexpected report test query: ${statement}`);
  };

  const app = express();
  app.locals.staffAuthorization = {
    signingKey: KEY,
    now: () => NOW,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async (userId) => identity(userId, 'ADMIN') },
  };
  app.use(express.json());
  app.use('/api/cafe', cafeRoutes);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  pool.query = originals.query;
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('report route requires the shared Admin role before it runs report SQL', async () => {
  const beforeCount = calls.length;
  const response = await fetch(`${baseUrl}/api/cafe/admin/reports`);
  assert.equal(response.status, 401);
  assert.equal(calls.length, beforeCount);
});

test('report aggregates completed sales and binds date, category, source, granularity and timezone filters', async () => {
  const params = new URLSearchParams({
    from: '2026-12-14T18:30:00.000Z', to: '2026-12-15T18:30:00.000Z',
    periodType: 'daily', periodLabel: 'Tuesday, 15 December 2026', granularity: 'hour',
    timeZone: 'Asia/Colombo', categoryId: CATEGORY_ID, orderType: 'mobile',
  });
  const response = await fetch(`${baseUrl}/api/cafe/admin/reports?${params}`, {
    headers: { authorization: `Bearer ${compact()}` },
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.success, true);
  assert.equal(body.data.period.label, 'Tuesday, 15 December 2026');
  assert.equal(body.data.filters.categoryName, 'Smoothies');
  assert.equal(body.data.filters.sourceLabel, 'Online pre-order');
  assert.equal(body.data.summary.ordersPlaced, 4);
  assert.equal(body.data.summary.pendingOrders, 1);
  assert.equal(body.data.summary.inProgressOrders, 2);
  assert.equal(body.data.summary.sales, 500);
  assert.equal(body.data.summary.pendingSales, 300);
  assert.equal(body.data.trend.find((bucket) => bucket.label === '9am').sales, 500);
  assert.equal(body.data.orders[0].orderNumber, '701');
  assert.equal(body.data.categoryBreakdown[0].name, 'Smoothies');
  assert.equal(body.data.sourceBreakdown[0].orders, 4);

  const reportCalls = calls.filter(({ statement }) => [SUMMARY_SQL, TREND_SQL, HOUR_SQL, CATEGORY_SQL, TOP_ITEMS_SQL, SOURCE_SQL, ORDER_ROWS_SQL].includes(statement));
  assert.equal(reportCalls.length, 7);
  for (const { values } of reportCalls) {
    assert.deepEqual(values, ['2026-12-14T18:30:00.000Z', '2026-12-15T18:30:00.000Z', CATEGORY_ID, 'PRE_ORDER', 'hour', 'Asia/Colombo']);
  }
  assert.match(SUMMARY_SQL, /SUM\(amount\) FILTER \(WHERE status = 'completed'\)/);
  assert.match(SUMMARY_SQL, /status IN \('pending', 'accepted', 'preparing', 'ready'\)/);
  assert.match(TOP_ITEMS_SQL, /WHERE status = 'completed'/);
  assert.match(REPORT_CTES, /CASE o\.order_type WHEN 'PRE_ORDER' THEN 'mobile' WHEN 'WALK_IN' THEN 'walk_in'/);
  assert.match(SOURCE_SQL, /SELECT order_type AS key/);
  assert.match(ORDER_ROWS_SQL, /WHEN 'pending' THEN 'New'/);
  assert.match(REPORT_CTES, /COALESCE\(oi\.item_name, i\.name, 'Unavailable item'\)/);
  assert.match(REPORT_CTES, /customer_profiles cp ON cp.id = o.customer_id/);
  assert.doesNotMatch(SUMMARY_SQL, /total_cost|unit_cost/);
});

test('report period rejects reversed and overly long ranges', async () => {
  for (const [from, to] of [
    ['2026-12-16T00:00:00.000Z', '2026-12-15T00:00:00.000Z'],
    ['2025-01-01T00:00:00.000Z', '2026-01-03T00:00:00.000Z'],
  ]) {
    const params = new URLSearchParams({ from, to, periodType: 'custom', periodLabel: 'Custom', granularity: 'month', timeZone: 'UTC' });
    const response = await fetch(`${baseUrl}/api/cafe/admin/reports?${params}`, { headers: { authorization: `Bearer ${compact()}` } });
    assert.equal(response.status, 400);
  }
});

test('report period type must match complete local calendar boundaries', async () => {
  const invalidPeriods = [
    { periodType: 'daily', from: '2026-12-14T18:30:00.000Z', to: '2026-12-16T18:30:00.000Z', granularity: 'hour' },
    { periodType: 'weekly', from: '2026-12-14T18:30:00.000Z', to: '2026-12-15T18:30:00.000Z', granularity: 'day' },
    { periodType: 'monthly', from: '2026-12-14T18:30:00.000Z', to: '2027-01-14T18:30:00.000Z', granularity: 'day' },
    { periodType: 'daily', from: '2026-12-14T19:00:00.000Z', to: '2026-12-15T19:00:00.000Z', granularity: 'hour' },
    { periodType: 'daily', from: '2026-12-15T00:00:00', to: '2026-12-16T00:00:00Z', granularity: 'hour' },
  ];
  for (const range of invalidPeriods) {
    const params = new URLSearchParams({
      ...range, periodLabel: 'Invalid range', timeZone: 'Asia/Colombo',
    });
    const response = await fetch(`${baseUrl}/api/cafe/admin/reports?${params}`, {
      headers: { authorization: `Bearer ${compact()}` },
    });
    assert.equal(response.status, 400);
  }
});
