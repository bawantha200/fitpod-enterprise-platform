import test from 'node:test';
import assert from 'node:assert/strict';
import { createCafeStaffReportApi } from './cafeStaffReportApi.js';

const validReport = {
  period: { from: '2026-12-20', to: '2026-12-21', timeZone: 'Asia/Colombo' },
  filters: { orderType: 'WALK_IN' },
  generatedAt: '2026-12-21T00:00:00.000Z',
  summary: {
    ordersPlaced: 2, completedOrders: 1, pendingOrders: 1, inProgressOrders: 0,
    rejectedOrders: 0, cancelledOrders: 0, completedSales: 850, averageCompletedOrderValue: 850,
  },
  topItems: [{ name: 'Latte', category: 'Coffee', quantity: 1, lineValueBeforeOrderDiscounts: 900 }],
};

test('Staff report API sends date, timezone and optional order type to the Staff endpoint', async () => {
  const calls = [];
  const api = createCafeStaffReportApi(async (path, options) => {
    calls.push({ path, options });
    return validReport;
  });
  const signal = new AbortController().signal;
  const report = await api.getReport({ from: '2026-12-20', to: '2026-12-21', timeZone: 'Asia/Colombo', orderType: 'WALK_IN' }, signal);
  assert.equal(report, validReport, 'validated response is returned without remapping or changing backend values');
  assert.equal(calls[0].path, '/cafe/reports?from=2026-12-20&to=2026-12-21&timeZone=Asia%2FColombo&orderType=WALK_IN');
  assert.equal(calls[0].options.signal, signal);
});

test('Staff report API omits the all-order-types parameter and preserves transport errors', async () => {
  const paths = [];
  const api = createCafeStaffReportApi(async (path) => { paths.push(path); return validReport; });
  await api.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' });
  assert.equal(paths[0], '/cafe/reports?from=2026-12-20&to=2026-12-20&timeZone=UTC');
  const failure = new Error('Report unavailable');
  const broken = createCafeStaffReportApi(async () => { throw failure; });
  await assert.rejects(() => broken.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' }), (error) => error === failure);
});

test('Staff report API rejects missing or null summary objects', async () => {
  for (const summary of [undefined, null]) {
    const api = createCafeStaffReportApi(async () => ({ ...validReport, summary }));
    await assert.rejects(() => api.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' }), /response was invalid/);
  }
});

test('Staff report API rejects a missing required summary metric', async () => {
  const summary = { ...validReport.summary };
  delete summary.completedSales;
  const api = createCafeStaffReportApi(async () => ({ ...validReport, summary }));
  await assert.rejects(() => api.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' }), /response was invalid/);
});

test('Staff report API rejects missing topItems and malformed item structures', async () => {
  for (const response of [
    { ...validReport, topItems: undefined },
    { ...validReport, topItems: null },
    { ...validReport, topItems: [{ name: 'Latte', category: 'Coffee', quantity: 'one', lineValueBeforeOrderDiscounts: 900 }] },
  ]) {
    const api = createCafeStaffReportApi(async () => response);
    await assert.rejects(() => api.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' }), /response was invalid/);
  }
});

test('Staff report API rejects null and non-object responses', async () => {
  for (const response of [null, 'not a report']) {
    const api = createCafeStaffReportApi(async () => response);
    await assert.rejects(() => api.getReport({ from: '2026-12-20', to: '2026-12-20', timeZone: 'UTC' }), /response was invalid/);
  }
});
