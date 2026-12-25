import test from 'node:test';
import assert from 'node:assert/strict';
import { changeoverSummary } from '../src/admin/features/booking-management/models/changeoverSummary.js';

const settings = { changeoverDurationMinutes: 20 };
const day = (...lengths) => ({
  availableSlots: [{ slots: [] }],
  changeoverBuffers: lengths.map(minutes => ({
    startTime: '2090-03-01T08:00:00Z', endTime: `2090-03-01T08:${minutes}:00Z`,
  })),
});
test('uniform day identifies schedule separately', () => {
  assert.equal(changeoverSummary({ settings, days:[day(20,20)] }, false), '20 min scheduled changeover');
});
test('range cannot claim the first schedule applies across changing days', () => {
  const text = changeoverSummary({ settings, days:[day(20),day(10)] }, true);
  assert.match(text, /vary by day/);
  assert.doesNotMatch(text, /20 min/);
  assert.match(text, /Mixed/);
  assert.match(changeoverSummary({ settings, days:[day(),day()] }, true), /vary by day/);
});
test('mixed issued spans and different historical span', () => {
  assert.match(changeoverSummary({ settings, days:[day(20,10)] }, false), /Mixed/);
  assert.match(changeoverSummary({ settings, days:[day(10)] }, false), /differs/);
});
test('no historical schedule or buffer is inferred', () => {
  const text = changeoverSummary({ settings, days:[{ events:[{ id:'a', blocksAvailability:true }] }] }, false);
  assert.doesNotMatch(text, /20 min/);
  assert.match(text, /buffers unavailable/);
});
