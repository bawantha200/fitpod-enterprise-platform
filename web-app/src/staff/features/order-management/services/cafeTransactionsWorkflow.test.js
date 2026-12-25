import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCafeOrderDetails, loadCafeOrderTransactions } from './cafeTransactionsWorkflow.js';

const order = (id, status, createdAt = '2026-12-22T10:00:00Z') => ({
  id, orderNumber: id, customerName: 'Customer', source: 'mobile', status, createdAt, items: [], total: 0,
});

test('loads incoming and history through the existing Staff order API and combines returned records', async () => {
  const calls = [];
  const signal = new AbortController().signal;
  const api = { listStaffOrders: async (params, requestSignal) => {
    calls.push({ params, signal: requestSignal });
    return params.bucket === 'incoming'
      ? [order('1', 'pending')]
      : [order('2', 'completed', '2026-12-23T10:00:00Z')];
  } };

  const result = await loadCafeOrderTransactions(api, signal);
  assert.deepEqual(calls.map(({ params }) => params.bucket), ['incoming', 'history']);
  assert.ok(calls.every(({ signal: receivedSignal }) => receivedSignal === signal));
  assert.deepEqual(result.orders.map(({ id }) => id), ['2', '1']);
  assert.equal(result.error, '');
  assert.equal(result.authRequired, false);
});

test('empty Staff order buckets produce a successful empty result', async () => {
  const result = await loadCafeOrderTransactions({ listStaffOrders: async () => [] });
  assert.deepEqual(result, { orders: [], error: '', authRequired: false });
});

test('preserves partial order data and returns an error when one bucket fails', async () => {
  const result = await loadCafeOrderTransactions({
    listStaffOrders: async ({ bucket }) => {
      if (bucket === 'history') throw new Error('History feed unavailable.');
      return [order('3', 'pending')];
    },
  });
  assert.deepEqual(result.orders.map(({ id }) => id), ['3']);
  assert.equal(result.error, 'History feed unavailable.');
  assert.equal(result.authRequired, false);
});

test('flags expired or denied Staff sessions without changing the auth transport', async () => {
  const result = await loadCafeOrderTransactions({
    listStaffOrders: async ({ bucket }) => {
      if (bucket === 'incoming') throw Object.assign(new Error('Staff session expired.'), { status: 401 });
      return [];
    },
  });
  assert.equal(result.authRequired, true);
  assert.match(result.error, /session expired/i);
});

test('retrying after a failed read issues the same authorized bucket requests again', async () => {
  let attempt = 0;
  const api = { listStaffOrders: async () => {
    attempt += 1;
    if (attempt === 1) throw new Error('Temporary request failure.');
    return [order('4', 'completed')];
  } };
  const first = await loadCafeOrderTransactions(api);
  const second = await loadCafeOrderTransactions(api);
  assert.match(first.error, /temporary request failure/i);
  assert.equal(second.error, '');
  assert.equal(second.orders.length, 1);
});

test('loads order detail and reports detail errors without inferring payment data', async () => {
  const actual = order('5', 'completed');
  const success = await loadCafeOrderDetails({ getStaffOrder: async (id) => {
    assert.equal(id, actual.id);
    return actual;
  } }, actual.id);
  assert.equal(success.order, actual);
  assert.equal(success.error, '');
  assert.equal(Object.hasOwn(success.order, 'paymentStatus'), false);

  const failure = await loadCafeOrderDetails({ getStaffOrder: async () => { throw new Error('Detail unavailable.'); } }, actual.id);
  assert.equal(failure.order, null);
  assert.equal(failure.error, 'Detail unavailable.');
});
