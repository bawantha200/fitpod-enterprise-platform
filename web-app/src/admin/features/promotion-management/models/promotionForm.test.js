import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyPromotionForm,
  localDateTimeToIso,
  parseUuidList,
  promotionToForm,
  validatePromotionForm,
} from './promotionForm.js';

const customerId = '11111111-1111-4111-8111-111111111111';
const itemId = '22222222-2222-4222-8222-222222222222';
const categoryId = '33333333-3333-4333-8333-333333333333';

test('converts local date/time values using the configured IANA timezone', () => {
  assert.equal(localDateTimeToIso('2026-12-25T09:00', 'Asia/Colombo'), '2026-12-25T03:30:00.000Z');
  assert.throws(() => localDateTimeToIso('2026-02-31T09:00', 'UTC'), /calendar date/);
  assert.throws(() => localDateTimeToIso('2026-03-08T02:30', 'America/New_York'), /does not exist/);
  assert.throws(() => localDateTimeToIso('2026-12-25T09:00', 'Not/A-Timezone'), /Invalid time zone/);
});

test('converts a backend promotion into editable local form values', () => {
  const form = promotionToForm({
    name: 'Coffee offer', description: 'Morning', promoCode: 'COFFEE10',
    discountType: 'percentage', discountValue: '10.00', eligibilityScope: 'selected_targets',
    audienceType: 'selected_customers', startsAt: '2026-12-25T03:30:00.000Z',
    endsAt: '2026-12-31T18:30:00.000Z', timezoneName: 'Asia/Colombo',
    maxRedemptions: 25, perCustomerLimit: 1, isActive: true,
    productIds: [itemId], categoryIds: [categoryId], customerIds: [customerId],
  });
  assert.equal(form.startsAt, '2026-12-25T09:00');
  assert.equal(form.endsAt, '2027-01-01T00:00');
  assert.equal(form.customerIdsText, customerId);
  assert.deepEqual(form.productIds, [itemId]);
});

test('validates and creates selected-target, selected-customer promotion payloads', () => {
  const form = {
    ...emptyPromotionForm('Asia/Colombo'),
    name: 'Coffee offer', description: ' Morning special ', promoCode: ' COFFEE10 ',
    discountValue: '10', eligibilityScope: 'selected_targets', audienceType: 'selected_customers',
    startsAt: '2026-12-25T09:00', endsAt: '2026-12-31T23:59',
    productIds: [itemId], categoryIds: [categoryId], customerIdsText: customerId,
    maxRedemptions: '25', perCustomerLimit: '1', isActive: true,
  };
  const result = validatePromotionForm(form);
  assert.deepEqual(result.errors, {});
  assert.deepEqual(result.payload, {
    name: 'Coffee offer', description: 'Morning special', promoCode: 'COFFEE10',
    discountType: 'percentage', discountValue: '10.00',
    eligibilityScope: 'selected_targets', audienceType: 'selected_customers',
    startsAt: '2026-12-25T03:30:00.000Z', endsAt: '2026-12-31T18:29:00.000Z',
    timezoneName: 'Asia/Colombo', maxRedemptions: 25, perCustomerLimit: 1,
    isActive: true, productIds: [itemId], categoryIds: [categoryId], customerIds: [customerId],
  });
});

test('rejects invalid percentage, date order, limits, duplicate IDs and empty selections', () => {
  const result = validatePromotionForm({
    ...emptyPromotionForm('UTC'), name: 'Bad offer', discountValue: '100.01',
    startsAt: '2026-12-31T12:00', endsAt: '2026-12-31T12:00',
    eligibilityScope: 'selected_targets', audienceType: 'selected_customers',
    productIds: [], categoryIds: [], customerIdsText: `${customerId}, ${customerId}`,
    maxRedemptions: '0', perCustomerLimit: '1.5',
  });
  assert.match(result.errors.discountValue, /cannot exceed/);
  assert.match(result.errors.endsAt, /after the start/);
  assert.match(result.errors.targets, /Select at least one/);
  assert.match(result.errors.customerIdsText, /must not be repeated/);
  assert.match(result.errors.maxRedemptions, /positive whole number/);
  assert.match(result.errors.perCustomerLimit, /positive whole number/);
});

test('parses comma and newline separated customer profile identifiers', () => {
  assert.deepEqual(parseUuidList(` ${customerId},\n${itemId} `), [customerId, itemId]);
});
