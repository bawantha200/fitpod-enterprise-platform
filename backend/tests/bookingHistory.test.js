const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const controller = require('../src/modules/booking/controllers/bookingController');

test('booking history includes owners and accepted participants and preserves historical pods', async (context) => {
  const rows = [
    { id: 'old-booking', created_at: new Date('2026-09-01T10:15:00Z'), pod_location: 'Colombo', pod_name: 'Retired pod', total_amount: '2500.00', status: 'COMPLETED', payment_status: 'COMPLETED' },
    { id: 'missing-location', created_at: new Date('2026-10-01T10:15:00Z'), pod_location: null, pod_name: null, status: 'PENDING', payment_status: 'PARTIAL' },
  ];
  context.mock.method(pool, 'query', async (query, params) => {
    assert.deepEqual(params, ['request-user']);
    assert.match(query, /b\.created_at\b/);
    assert.match(query, /p\.location AS pod_location/);
    assert.match(query, /customer_profiles WHERE user_id = \$1/);
    assert.match(query, /c\.id = b\.customer_id\s+UNION\s+SELECT b\.id FROM booking_participants viewer JOIN customer c ON c\.id = viewer\.customer_id/);
    assert.match(query, /viewer\.status IN \('ACCEPTED', 'PAID'\)/);
    assert.match(query, /LEFT JOIN pods p ON p\.id = b\.pod_id\s+WHERE b\.deleted_at IS NULL/);
    assert.match(query, /ORDER BY b\.start_time DESC/);
    assert.doesNotMatch(query, /\bp\.deleted_at|\bp\.status/);
    assert.match(query, /CASE WHEN b\.booking_type = 'SHARED' AND b\.status = 'PENDING'/);
    assert.match(query, /FROM booking_participants bp WHERE bp\.booking_id = b\.id/);
    assert.match(query, /max\(bp\.split_amount\) FILTER \(WHERE bp\.customer_id = c\.id\)/);
    return { rows };
  });
  const response = { status(code) { assert.equal(code, 200); return this; }, json(body) { return body; } };
  const result = await controller.getMyBookings({ user: { id: 'request-user' } }, response, assert.fail);
  assert.deepEqual(result.data.bookings, rows);
  assert.equal(JSON.parse(JSON.stringify(result)).data.bookings[0].created_at, '2026-09-01T10:15:00.000Z');
});
