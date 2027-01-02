import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardRange, previousComparison, totals, trendBuckets } from '../src/admin/features/dashboard/models/gymDashboard.js';
import { addDays } from '../src/admin/features/booking-management/models/bookingDates.js';

test('dashboard presets and custom dates use inclusive calendar ranges', () => {
  const today = '2027-01-02';
  assert.deepEqual(dashboardRange('1', today, {}), { from: today, to: today });
  assert.deepEqual(dashboardRange('30', today, {}), { from: '2026-12-04', to: today });
  const ninety = { from: addDays(today, -89), to: today };
  assert.deepEqual(dashboardRange('custom', today, ninety), ninety);
  for (const range of [
    { from: addDays(today, -90), to: today }, { from: today, to: addDays(today, -1) },
    { from: today, to: addDays(today, 1) }, { from: '2026-02-29', to: '2026-03-01' }, {},
  ]) assert.equal(dashboardRange('custom', today, range), null);
});

test('long trend ranges preserve the totals for both periods, including the last partial bucket', () => {
  const daily = Array.from({ length: 90 }, (_, i) => ({
    day: addDays('2026-10-05', i), previousDay: addDays('2026-07-07', i),
    current: 2, previous: 1, completed: 1, previousCompleted: 0,
  }));
  const buckets = trendBuckets(daily);
  assert.equal(buckets.length, 13);
  assert.equal(buckets.at(-1).end, daily.at(-1).day);
  assert.equal(buckets.at(-1).current, 12);
  assert.deepEqual(totals(buckets), totals(daily));
  assert.equal(trendBuckets(daily.slice(0, 30)).length, 30);
});

test('period comparison does not divide by zero', () => {
  assert.match(previousComparison(0, 0), /both periods zero/);
  assert.match(previousComparison(5, 0), /percentage unavailable/);
  assert.equal(previousComparison(6, 4), '+50% vs previous period');
  assert.equal(previousComparison(0, 4), '-100% vs previous period');
});
