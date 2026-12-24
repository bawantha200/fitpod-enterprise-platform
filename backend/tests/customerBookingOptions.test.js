const test = require('node:test');
const assert = require('node:assert/strict');
const { customerBooking, customerOptions } = require('../src/modules/booking/services/customerOptions');

test('Colombo boundary invalidates the old key and honours zero and unlimited horizons', () => {
  const snapshot = {
    decision:{at:'2026-12-31T18:29:59.999999Z', version:'7'},
    settings:{availability_interval_minutes:10,changeover_duration_minutes:15,hold_duration_minutes:6},
    rules:{maxAdvanceBookingDays:0}, durations:[{id:'d',duration_minutes:45}],
  };
  const before=customerOptions(snapshot,'2027-01-01');
  assert.equal(before.today,'2026-12-31');
  assert.equal(before.allowed,false);
  snapshot.decision.at='2026-12-31T18:30:00.000000Z';
  const after=customerOptions(snapshot,'2027-01-01');
  assert.notEqual(after.selectionKey,before.selectionKey);
  assert.equal(after.allowed,true);
  assert.equal(after.today,after.lastDate);
  assert.equal(customerOptions(snapshot,'2026-12-31').allowed,false);
  snapshot.rules.maxAdvanceBookingDays=null;
  assert.equal(customerOptions(snapshot,'2090-12-31').allowed,true);
  assert.throws(()=>customerOptions(snapshot,'2027-02-29'),{statusCode:400});
});

test('customer hold, details and group responses retain public commitments without raw configuration evidence',()=>{
  const publicFields={hold_expires_at:'expiry',server_now:'clock',paid_cancellation:{deadline:'deadline'},occupied_until:'end'};
  const issued={...publicFields,configuration_revision:3,configuration_decided_at:'decision',paid_cancellation_window_minutes_snapshot:60};
  assert.deepEqual(customerBooking(issued),publicFields);
  assert.deepEqual(customerBooking({booking:issued}),{booking:publicFields});
  assert.deepEqual(customerBooking({bookings:[issued]}),{bookings:[publicFields]});
  assert.equal(issued.configuration_revision,3);
});
