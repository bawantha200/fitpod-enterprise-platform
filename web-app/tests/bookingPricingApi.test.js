import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BookingPricingApiError, bookingPricingErrorMessage, createAdminBookingPricingApi,
} from '../src/admin/features/booking-pricing/services/adminBookingPricingApi.js';

const updatedAt = '2026-12-10T10:20:30.123456Z';
const rule = (overrides = {}) => ({
  id: '11111111-1111-4111-8111-111111111111', rule_name: 'Default', start_time: null,
  end_time: null, price_per_hour: '2000.00', is_default: true, is_active: true,
  applicable_days: [0, 1, 2, 3, 4, 5, 6], created_at: updatedAt, updated_at: updatedAt, ...overrides,
});

test('pricing service uses Admin relative paths and preserves decimal and microsecond strings', async () => {
  const calls = [];
  const api = createAdminBookingPricingApi(async (options) => {
    calls.push(options);
    return { data: { success: true, message: 'ok', data: options.method === 'GET' && options.path === '/booking-pricing'
      ? [rule({ price_per_hour: '99999999.99' })] : rule({ price_per_hour: '99999999.99' }) } };
  });
  const [listed] = await api.listPricingRules();
  const fetched = await api.getPricingRule(rule().id);
  const created = await api.createPricingRule({ rule_name: 'New', price_per_hour: '2500.50', start_time: '17:00', end_time: '20:00', applicable_days: [1] });
  const updated = await api.updatePricingRule(rule().id, { rule_name: 'Updated', price_per_hour: '2500.50' }, updatedAt);
  const activated = await api.setPricingRuleActivation(rule().id, false, updatedAt);

  assert.deepEqual(calls.map(({ method, path }) => [method, path]), [
    ['GET', '/booking-pricing'], ['GET', `/booking-pricing/${rule().id}`],
    ['POST', '/booking-pricing'], ['PATCH', `/booking-pricing/${rule().id}`],
    ['PATCH', `/booking-pricing/${rule().id}/activation`],
  ]);
  assert.equal(listed.price_per_hour, '99999999.99');
  assert.equal(fetched.updated_at, updatedAt);
  assert.equal(created.price_per_hour, '99999999.99');
  assert.equal(updated.updated_at, updatedAt);
  assert.equal(activated.price_per_hour, '99999999.99');
  assert.deepEqual(calls[2].data, { rule_name: 'New', price_per_hour: '2500.50', start_time: '17:00', end_time: '20:00', applicable_days: [1] });
  assert.deepEqual(calls[3].data, { rule_name: 'Updated', price_per_hour: '2500.50', expected_updated_at: updatedAt });
  assert.deepEqual(calls[4].data, { is_active: false, expected_updated_at: updatedAt });
});

test('pod selection, retry and switching use transport params and populate each response', async () => {
  const calls = [];
  const podA = '11111111-1111-4111-8111-111111111111';
  const podB = '22222222-2222-4222-8222-222222222222';
  const api = createAdminBookingPricingApi(async options => {
    calls.push(options);
    const selected = options.params.podId === podA ? 'Pod A default' : 'Pod B default';
    return { data: { success: true, data: [rule({ rule_name: selected })] } };
  });
  const first = await api.listPricingRules(undefined, podA);
  const retry = await api.listPricingRules(undefined, podA);
  const switched = await api.listPricingRules(undefined, podB);
  assert.equal(first[0].rule_name, 'Pod A default');
  assert.equal(retry[0].rule_name, 'Pod A default');
  assert.equal(switched[0].rule_name, 'Pod B default');
  assert.deepEqual(calls.map(call => [call.method, call.path, call.params]), [
    ['GET', '/booking-pricing', { podId: podA }],
    ['GET', '/booking-pricing', { podId: podA }],
    ['GET', '/booking-pricing', { podId: podB }],
  ]);
});

test('service rejects invalid or imprecise responses instead of treating them as empty data', async () => {
  const badList = createAdminBookingPricingApi(async () => ({ data: { success: true, data: [] } }));
  assert.deepEqual(await badList.listPricingRules(), []);
  const malformed = createAdminBookingPricingApi(async () => ({ data: { success: true, data: [rule({ updated_at: '2026-12-10T10:20:30.123Z' })] } }));
  await assert.rejects(malformed.listPricingRules(), { kind: 'response' });
  const failed = createAdminBookingPricingApi(async () => ({ data: { success: false } }));
  await assert.rejects(failed.listPricingRules(), { kind: 'response' });
});

test('backend statuses map to actionable validation, conflict, auth and availability messages', () => {
  for (const [status, phrase] of [[400, 'correct'], [401, 'expired'], [403, 'authorized'], [404, 'no longer exists'],
    [409, 'overlaps another active rule or changed since you loaded it'], [503, 'temporarily unavailable'], [500, 'server could not complete']]) {
    assert.match(bookingPricingErrorMessage(new BookingPricingApiError('failed', status)), new RegExp(phrase, 'i'));
  }
  assert.match(bookingPricingErrorMessage(new BookingPricingApiError('network')), /reach.*service/i);
});

test('API failure rejects without returning synthetic rules and generic 409 does not claim a stale token', async () => {
  const api = createAdminBookingPricingApi(async () => {
    throw Object.assign(new Error('sanitized request failure'), { kind: 'failed', status: 409 });
  });
  await assert.rejects(api.listPricingRules(), { kind: 'failed', status: 409 });
  const message = bookingPricingErrorMessage(new BookingPricingApiError('failed', 409));
  assert.match(message, /overlaps another active rule or changed since you loaded it/);
  assert.doesNotMatch(message, /stale|concurrency/i);
});
