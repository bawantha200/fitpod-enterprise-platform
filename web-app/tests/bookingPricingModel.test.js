import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyPricingRuleForm, filterPricingRules, formatApplicableDays, formatPrice,
  formatPricingCount, summarizePricingRules, toPricingRuleForm, validatePrice, validatePricingRule,
} from '../src/admin/features/booking-pricing/models/bookingPricingModel.js';

const defaultRule = {
  id: 'default', rule_name: 'Default Booking Price', price_per_hour: '2000.00', start_time: null, end_time: null,
  applicable_days: [0, 1, 2, 3, 4, 5, 6], is_default: true, is_active: true,
};
const eveningRule = {
  id: 'evening', rule_name: 'Weekday Evening', price_per_hour: '2500.50', start_time: '17:00', end_time: '21:00',
  applicable_days: [1, 2, 3, 4, 5], is_default: false, is_active: true,
};
const inactiveRule = {
  id: 'weekend', rule_name: 'Weekend Morning', price_per_hour: '2250.50', start_time: '08:00', end_time: '12:00',
  applicable_days: [0, 6], is_default: false, is_active: false,
};
const rules = [defaultRule, eveningRule, inactiveRule];
const validSpecial = (overrides = {}) => ({
  rule_name: 'Late Evening', price_per_hour: '2750.50', applicable_days: [1, 2],
  start_time: '21:00', end_time: '23:00', ...overrides,
});

test('validates positive decimal prices and numeric(10,2) limits', () => {
  assert.equal(validatePrice('0'), 'Price must be greater than zero.');
  assert.equal(validatePrice('-1.00'), 'Enter a positive price with no more than two decimal places.');
  assert.equal(validatePrice('1.234'), 'Enter a positive price with no more than two decimal places.');
  assert.equal(validatePrice('1e3'), 'Enter a positive price with no more than two decimal places.');
  assert.match(validatePrice('100000000'), /cannot exceed/);
  assert.equal(validatePrice('99999999.99'), '');
  assert.equal(validatePrice('0.01'), '');
});

test('validates rule name and unique applicable weekdays', () => {
  assert.match(validatePricingRule(validSpecial({ rule_name: ' ' }), { rules }).rule_name, /required/);
  assert.match(validatePricingRule(validSpecial({ rule_name: 'x'.repeat(101) }), { rules }).rule_name, /100/);
  for (const days of [[], [1, 1], [7], ['1']]) assert.ok(validatePricingRule(validSpecial({ applicable_days: days }), { rules }).applicable_days);
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [0, 6], start_time: '12:00', end_time: '13:00' }), { rules }), {});
});

test('prevents active overlaps but permits adjacent windows and different weekdays', () => {
  assert.match(validatePricingRule(validSpecial({ applicable_days: [1], start_time: '20:30' }), { rules }).time, /overlaps/);
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [1], start_time: '21:00' }), { rules }), {});
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [0] }), { rules }), {});
  const inactive = { ...inactiveRule, applicable_days: [1], start_time: '18:00', end_time: '20:00' };
  assert.match(validatePricingRule(toPricingRuleForm(inactive), { rules: [...rules, inactive], excludeId: inactive.id }).time, /overlaps/);
});

test('rejects overnight and equal-time special rules', () => {
  assert.match(validatePricingRule(validSpecial({ start_time: '23:00', end_time: '02:00' }), { rules }).time, /later/);
  assert.match(validatePricingRule(validSpecial({ start_time: '21:00', end_time: '21:00' }), { rules }).time, /later/);
  assert.match(validatePricingRule(validSpecial({ start_time: '', end_time: '21:00' }), { rules }).time, /valid/);
});

test('protects default schedule while permitting a valid default name and price edit', () => {
  const defaultForm = toPricingRuleForm(defaultRule);
  defaultForm.rule_name = 'New default name';
  defaultForm.price_per_hour = '2500.50';
  assert.deepEqual(validatePricingRule(defaultForm, { isDefault: true }), {});
  assert.equal(defaultForm.price_per_hour, '2500.50');
  assert.ok(validatePricingRule({ ...defaultForm, applicable_days: [1, 2] }, { isDefault: true }).applicable_days);
  assert.ok(validatePricingRule({ ...defaultForm, start_time: '08:00' }, { isDefault: true }).time);
});

test('filters authoritative rules and summarizes their exact values', () => {
  assert.deepEqual(filterPricingRules(rules, { search: 'WEEKDAY', status: 'active', type: 'special' }).map(rule => rule.id), ['evening']);
  assert.equal(filterPricingRules(rules, { status: 'inactive' }).length, 1);
  assert.equal(filterPricingRules(rules, { type: 'default' }).length, 1);
  assert.deepEqual(summarizePricingRules(rules), { defaultPrice: '2000.00', total: 3, active: 2, inactive: 1 });
  assert.equal(formatPricingCount(0, true), 0);
  assert.equal(formatPricingCount(0, false), '—');
  assert.equal(formatApplicableDays(defaultRule.applicable_days), 'Every day');
  assert.equal(formatPrice('2500.50'), 'LKR 2,500.50');
  assert.deepEqual(emptyPricingRuleForm(), { rule_name: '', price_per_hour: '', applicable_days: [], start_time: '', end_time: '' });
});
