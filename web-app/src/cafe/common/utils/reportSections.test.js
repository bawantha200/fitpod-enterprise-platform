import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportCsv } from '../../../admin/features/reports/services/reportCsv.js';
import { describeReport } from '../../../admin/features/reports/models/reportSections.js';

const report = {
  period: {
    label: '15 Dec 2026', start: '2026-12-15T00:00:00.000Z',
    end: '2026-12-16T00:00:00.000Z', granularity: 'hour',
  },
  filters: { categoryName: 'Smoothies', sourceLabel: 'Walk-in' },
  generatedAt: '2026-12-16T00:00:00.000Z',
  summary: {
    sales: 500, ordersPlaced: 2, completedOrders: 1, pendingOrders: 1,
    averageOrderValue: 500, pendingSales: 200, inProgressOrders: 1,
    rejectedOrders: 0, cancelledOrders: 0, itemsSold: 2,
  },
  trend: [{ label: '9am', fullLabel: '9am', sales: 500, orders: 2 }],
  statusBreakdown: [{ label: 'Completed', count: 1 }],
  categoryBreakdown: [{ name: 'Smoothies', sales: 500, quantity: 2 }],
  topItems: [{ name: 'Protein shake', quantity: 2, sales: 500 }],
  sourceBreakdown: [{ label: 'Walk-in', orders: 2, sales: 500 }],
  hourBreakdown: [{ label: '9am', orders: 2 }],
  orders: [{
    orderNumber: 'FC-701', placedAt: '2026-12-15T09:00:00.000Z', customerName: 'Ada',
    sourceLabel: 'Walk-in', statusLabel: 'Completed', itemsText: '2 x Protein shake', amount: 500,
  }],
};

test('PDF and Word report description uses the loaded report summary and order rows', () => {
  const description = describeReport(report);
  assert.equal(description.summaryCards.find(({ label }) => label === 'Sales').value, 'Rs. 500');
  assert.equal(description.summaryCards.find(({ label }) => label === 'Pending orders').value, '1');
  assert.deepEqual(description.orderRows[0].slice(0, 1), ['FC-701']);
  assert.match(description.orderRows[0][6], /500/);
});

test('CSV export source includes server-loaded summary and order data', () => {
  const csv = buildReportCsv(report);
  assert.match(csv, /Sales \(completed orders\),500/);
  assert.match(csv, /Pending orders,1/);
  assert.match(csv, /FC-701/);
  assert.match(csv, /2 x Protein shake/);
});
