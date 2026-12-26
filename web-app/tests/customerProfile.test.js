import assert from 'node:assert/strict';
import test from 'node:test';
import { ageOn, bmiFor, calendarToday, measurementValue, normalizePhone } from '../src/customer/features/profile/profileModel.js';

test('age follows the Colombo calendar, including leap-day birthdays', () => {
  assert.equal(calendarToday(new Date('2026-12-22T20:00:00Z')), '2026-12-23');
  assert.equal(ageOn('2000-02-29', '2026-02-28'), 25);
  assert.equal(ageOn('2000-02-29', '2026-03-01'), 26);
  assert.equal(ageOn('2008-12-23', '2026-12-23'), 18);
  for (const birth of ['', '0000-01-01', '2027-01-01', '2020-02-30']) assert.equal(ageOn(birth, '2026-12-23'), null);
});

test('phone accepts a local number with a country code or an existing international number', () => {
  assert.equal(normalizePhone('+94', '077 123 4567'), '+94771234567');
  assert.equal(normalizePhone('', '+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('+39', '06 1234 5678'), '+390612345678');
  assert.equal(normalizePhone('+94', ''), null);
  assert.throws(() => normalizePhone('', '0771234567'), /valid international phone/);
});

test('BMI categories use the unrounded value and never apply to minors or unknown ages', () => {
  for (const [weight, category] of [[18.49, 'Underweight'], [18.5, 'Normal weight'], [24.99, 'Normal weight'],
    [25, 'Overweight'], [29.99, 'Overweight'], [30, 'Obesity']]) {
    assert.equal(bmiFor(100, weight, 18).category.label, category);
  }
  assert.equal(bmiFor(100, 24.99, 18).display, '25.0');
  assert.equal(bmiFor(100, 2, 18).position, 0);
  assert.equal(bmiFor(100, 80, 18).position, 100);
  assert.equal(bmiFor(160, 53, 17).category, undefined);
  assert.equal(bmiFor(160, 53, null).category, undefined);
  for (const value of ['', 0, -2, Infinity, NaN, 1000, '1.999', '1e1']) assert.equal(measurementValue(value), null);
  assert.equal(bmiFor('', 65, 18), null);
});
