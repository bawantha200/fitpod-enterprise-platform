const assert = require('node:assert/strict');
const test = require('node:test');
const { formatDuration } = require('../src/utils/formatDuration');

test('formats the five booking durations', () => {
  assert.deepEqual([60, 90, 120, 150, 180].map(formatDuration), [
    '1 hour', '1 hour 30 minutes', '2 hours', '2 hours 30 minutes', '3 hours',
  ]);
});

test('uses singular units and omits missing or zero units', () => {
  assert.equal(formatDuration(1), '1 minute');
  assert.equal(formatDuration(15), '15 minutes');
  assert.equal(formatDuration(61), '1 hour 1 minute');
  assert.equal(formatDuration('121'), '2 hours 1 minute');
  for (const unknown of [undefined, null, '', 0, -1, NaN]) {
    assert.equal(formatDuration(unknown), '');
  }
});
