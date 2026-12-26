const test = require('node:test');
const assert = require('node:assert/strict');
const { indexBookingTimes } = require('../src/viewmodels/bookingTimeOptions');

test('dated picker accepts new identities and refuses mixed decisions', () => {
  const d = [{ id: 'new', durationMinutes: 45 }];
  const data = {new:{selectionKey:'a', slots:[{startTime:'2030-01-01T02:30Z',endTime:'2030-01-01T03:15Z'}]}};
  assert.equal([...indexBookingTimes(d, data, {selectionKey:'a'}).values()][0][0].duration.id, 'new');
  assert.throws(() => indexBookingTimes(d, data, {selectionKey:'b'}), /changed/);
});
