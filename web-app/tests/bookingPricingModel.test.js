import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPricingRule, createDevelopmentPricingRules, editPricingRule,
  filterPricingRules, formatPricingCount, setPricingRuleActive, summarizePricingRules,
  toPricingRuleForm, validatePrice, validatePricingRule,
} from '../src/admin/features/booking-pricing/models/bookingPricingModel.js';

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

test('validates rule name and unique applicable days from Sunday 0 to Saturday 6', () => {
  const rules = createDevelopmentPricingRules();
  assert.match(validatePricingRule(validSpecial({ rule_name: ' '.repeat(2) }), { rules }).rule_name, /required/);
  assert.match(validatePricingRule(validSpecial({ rule_name: 'x'.repeat(101) }), { rules }).rule_name, /100/);
  assert.ok(validatePricingRule(validSpecial({ applicable_days: [] }), { rules }).applicable_days);
  assert.ok(validatePricingRule(validSpecial({ applicable_days: [1, 1] }), { rules }).applicable_days);
  assert.ok(validatePricingRule(validSpecial({ applicable_days: [7] }), { rules }).applicable_days);
  assert.ok(validatePricingRule(validSpecial({ applicable_days: ['1'] }), { rules }).applicable_days);
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [0, 6], start_time: '12:00', end_time: '13:00' }), { rules }), {});
});

test('rejects overlapping active special periods on a shared day', () => {
  const rules = createDevelopmentPricingRules();
  const result = validatePricingRule(validSpecial({ applicable_days: [1], start_time: '20:30' }), { rules });
  assert.match(result.time, /overlaps/);
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [0] }), { rules }), {});
});

test('allows adjacent periods and rejects overnight or equal-time windows', () => {
  const rules = createDevelopmentPricingRules();
  assert.deepEqual(validatePricingRule(validSpecial({ applicable_days: [1], start_time: '21:00' }), { rules }), {});
  assert.match(validatePricingRule(validSpecial({ start_time: '23:00', end_time: '02:00' }), { rules }).time, /later/);
  assert.match(validatePricingRule(validSpecial({ start_time: '21:00', end_time: '21:00' }), { rules }).time, /later/);
  assert.match(validatePricingRule(validSpecial({ start_time: '', end_time: '21:00' }), { rules }).time, /valid/);
});

test('protects the full-week null-time active default', () => {
  const rules = createDevelopmentPricingRules();
  const defaultRule = rules[0];
  assert.ok(validatePricingRule({ ...validSpecial(), applicable_days: [1, 2, 3, 4, 5], start_time: '', end_time: '' }, { isDefault: true, rules }).applicable_days);
  assert.ok(validatePricingRule({ ...validSpecial(), applicable_days: [0, 1, 2, 3, 4, 5, 6], start_time: '08:00' }, { isDefault: true, rules }).time);
  assert.equal(setPricingRuleActive(rules, defaultRule.id, false)[0].is_active, true);
});

test('searches, filters, and calculates pricing summary statistics', () => {
  const rules = createDevelopmentPricingRules();
  assert.deepEqual(filterPricingRules(rules, { search: 'WEEKDAY', status: 'active', type: 'special' }).map((rule) => rule.id), ['demo-pricing-weekday-evening']);
  assert.equal(filterPricingRules(rules, { status: 'inactive' }).length, 1);
  assert.equal(filterPricingRules(rules, { type: 'default' }).length, 1);
  assert.deepEqual(summarizePricingRules(rules), { defaultPrice: '2000.00', total: 3, active: 2, inactive: 1 });
  assert.equal(formatPricingCount(0, true), 0);
  assert.equal(formatPricingCount(0, false), '—');
});

test('simulates local add, edit, activation, and deactivation only', () => {
  const initial = createDevelopmentPricingRules();
  const added = addPricingRule(initial, validSpecial(), 'local-rule');
  assert.equal(added.length, 4);
  assert.equal(added[3].price_per_hour, '2750.50');
  assert.equal(added[3].is_active, true);
  const edited = editPricingRule(added, 'local-rule', validSpecial({ rule_name: 'Edited rule', price_per_hour: '2800' }));
  assert.equal(edited[3].rule_name, 'Edited rule');
  assert.equal(edited[3].price_per_hour, '2800.00');
  assert.equal(edited[0].price_per_hour, '2000.00');
  const deactivated = setPricingRuleActive(edited, 'local-rule', false);
  assert.equal(deactivated[3].is_active, false);
  const activated = setPricingRuleActive(deactivated, 'local-rule', true);
  assert.equal(activated[3].is_active, true);
});

test('allows valid inactive rules to reactivate and updates summary counts', () => {
  const rules = createDevelopmentPricingRules();
  const inactiveRule = rules.find((rule) => rule.id === 'demo-pricing-weekend-morning');
  assert.deepEqual(validatePricingRule(toPricingRuleForm(inactiveRule), {
    rules, excludeId: inactiveRule.id,
  }), {});

  const activated = setPricingRuleActive(rules, inactiveRule.id, true);
  assert.equal(activated.find((rule) => rule.id === inactiveRule.id).is_active, true);
  assert.deepEqual(summarizePricingRules(activated), {
    defaultPrice: '2000.00', total: 3, active: 3, inactive: 0,
  });
});

test('rejects reactivation when an inactive special rule overlaps an active rule', () => {
  const rules = createDevelopmentPricingRules();
  const inactiveRule = {
    ...rules.find((rule) => rule.id === 'demo-pricing-weekend-morning'),
    applicable_days: [1], start_time: '18:00', end_time: '20:00',
  };
  const activationRules = [rules[0], rules[1], inactiveRule];
  const errors = validatePricingRule(toPricingRuleForm(inactiveRule), {
    rules: activationRules, excludeId: inactiveRule.id,
  });

  assert.match(errors.time, /overlaps/);
  assert.equal(activationRules[2].is_active, false);
});
