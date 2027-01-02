import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPortalClock, startPortalClock } from '../src/shared/components/portalClock.js';

test('portal clock uses 24-hour Colombo time and rolls over at local midnight', () => {
  assert.deepEqual(formatPortalClock(new Date('2027-01-01T18:29:59Z')), {
    date: 'Friday, 01 January 2027', time: '23:59:59',
  });
  assert.deepEqual(formatPortalClock(new Date('2027-01-01T18:30:00Z')), {
    date: 'Saturday, 02 January 2027', time: '00:00:00',
  });
});

test('portal clock ticks once per second and cleans up its interval', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: new Date('2027-01-01T18:29:59Z') });
  const ticks = [];
  const stop = startPortalClock(now => ticks.push(formatPortalClock(now)));
  t.mock.timers.tick(1000);
  assert.deepEqual(ticks, [{ date: 'Saturday, 02 January 2027', time: '00:00:00' }]);
  stop();
  t.mock.timers.tick(2000);
  assert.equal(ticks.length, 1);
});
