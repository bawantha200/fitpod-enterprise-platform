import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCafeReportCsv, getCafeReportResponseError, getCafeReportViewState, validateCafeReportDates } from './cafeStaffReport.js';

const report = {
  period: { from: '2026-12-20', to: '2026-12-21', timeZone: 'Asia/Colombo' },
  filters: { orderType: 'all' },
  summary: { ordersPlaced: 3, completedOrders: 1, pendingOrders: 1, inProgressOrders: 0, rejectedOrders: 1, cancelledOrders: 0, completedSales: 850, averageCompletedOrderValue: 850 },
  topItems: [{ name: '=Latte', category: 'Coffee', quantity: 1, lineValueBeforeOrderDiscounts: 900 }],
  generatedAt: '2026-12-21T00:00:00.000Z',
};

test('report state distinguishes unavailable, loading, error, empty and successful results', () => {
  assert.equal(getCafeReportViewState({ available: false }), 'unavailable');
  assert.equal(getCafeReportViewState({ available: true, loading: true }), 'loading');
  assert.equal(getCafeReportViewState({ available: true, loading: false, error: 'offline' }), 'error');
  assert.equal(getCafeReportViewState({
    available: true, loading: false, report: { ...report, summary: { ...report.summary, ordersPlaced: 0 } },
  }), 'empty');
  assert.equal(getCafeReportViewState({ available: true, loading: false, report }), 'ready');
});

test('date range validation rejects malformed, reversed and oversized ranges', () => {
  assert.match(validateCafeReportDates('2026-02-30', '2026-03-01'), /calendar dates/);
  assert.match(validateCafeReportDates('2026-12-21', '2026-12-20'), /end date/);
  assert.match(validateCafeReportDates('2025-01-01', '2026-01-02'), /366 days/);
  assert.equal(validateCafeReportDates('2026-12-20', '2026-12-21'), '');
});

test('CSV is built from the API response and labels saved totals separately from payment settlement', () => {
  const csv = buildCafeReportCsv(report);
  assert.match(csv, /Completed sales/);
  assert.match(csv, /Saved order totals; not payment settlement data/);
  assert.match(csv, /Line value before order discounts/);
  assert.match(csv, /"'=Latte \(Coffee\)"/);
  assert.match(csv, /850/);
  assert.ok(csv.startsWith('\uFEFF'));
});

test('invalid report DTOs produce an error state and cannot be exported as believable zero-valued data', () => {
  const malformed = { ...report, summary: { ordersPlaced: 0 }, topItems: [] };
  assert.match(getCafeReportResponseError(malformed), /response was invalid/);
  assert.equal(getCafeReportViewState({ available: true, loading: false, report: malformed }), 'error');
  assert.throws(() => buildCafeReportCsv(malformed), /response was invalid/);
});
