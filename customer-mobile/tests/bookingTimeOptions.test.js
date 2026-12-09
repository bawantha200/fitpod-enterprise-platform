const assert = require('node:assert/strict');
const test = require('node:test');
const { getBookingTimeSelection, indexBookingTimes } = require('../src/viewmodels/bookingTimeOptions');

const base = Date.parse('2026-12-05T06:00:00+05:30');
const minute = 60000;
const at = (offset) => base + offset * minute;
const iso = (offset) => new Date(at(offset)).toISOString();
const slot = (start, end, price = 900) => ({ startTime: iso(start), endTime: iso(end), price, currency: 'LKR' });
const durations = [120, 180, 30, 60, 150, 90].map((minutes) => ({ id: `d${minutes}`, durationMinutes: minutes }));

test('indexes only the five supported durations with exact, server-returned time windows', () => {
  const availability = Object.fromEntries(durations.map(({ id, durationMinutes }) => [id, { slots: [slot(0, durationMinutes)] }]));
  availability.d90.slots.push(slot(15, 95));
  const times = indexBookingTimes(durations, availability);
  assert.deepEqual([...times.keys()], [base]);
  assert.deepEqual(times.get(base).map(({ endTime }) => endTime.getTime()), [60, 90, 120, 150, 180].map(at));
});

test('default finds the earliest upcoming start with a complete 60-minute session', () => {
  const times = indexBookingTimes(durations, {
    d60: { slots: [slot(45, 105, 1250), slot(0, 60), slot(30, 90, 1100)] },
    d90: { slots: [slot(15, 105), slot(30, 120)] },
  });
  const selection = getBookingTimeSelection(times, base);
  assert.equal(selection.start, at(30));
  assert.equal(selection.end.endTime.getTime(), at(90));
  assert.equal(selection.end.slot.price, 1100);
  assert.equal(selection.end.slot.currency, 'LKR');
});

test('a revised availability snapshot preserves a valid manual choice or uses the shortest valid duration', () => {
  const times = indexBookingTimes(durations, {
    d60: { slots: [slot(15, 75)] },
    d90: { slots: [slot(30, 120)] },
    d180: { slots: [slot(30, 210)] },
  });
  const kept = getBookingTimeSelection(times, base, at(30), 'd180');
  assert.equal(kept.start, at(30));
  assert.equal(kept.end.duration.id, 'd180');
  assert.equal(getBookingTimeSelection(times, base, at(30), 'd120').end.duration.id, 'd90');
  assert.equal(getBookingTimeSelection(times, base, at(45), 'd180').start, at(15));
});

test('no default is chosen without an upcoming 60-minute session, but valid manual choices survive', () => {
  const times = indexBookingTimes(durations, {
    d60: { slots: [slot(0, 60)] },
    d150: { slots: [slot(15, 165)] },
  });
  assert.equal(getBookingTimeSelection(times, base), null);
  assert.equal(getBookingTimeSelection(times, base, at(15), 'd150').end.duration.id, 'd150');
  assert.equal(getBookingTimeSelection(times, at(15), at(15), 'd150'), null);
});
