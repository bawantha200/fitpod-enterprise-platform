const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const service = require('../src/modules/booking/services/bookingService');
const { identifyFunding } = require('../src/modules/booking/services/paidBookingCancellationService');
const { splitGroupTotal, toCents, toDecimal } = require('../src/shared/money/groupBookingMoney');
const hash = data => createHash('sha256').update(data).digest('hex');

// Optional side-by-side comparison against the pre-optimization working copy.
// The fixed output fingerprint also runs without the local reference file.
function reference() {
  const source = readFileSync(process.env.M026_REFERENCE, 'utf8').replaceAll('\r', '');
  assert.equal(hash(source), '89965fabd84c68742d33aab8d2d9354c9a78ebae2ac2bf5c89d39a79be248f9c');
  const file = require.resolve('../src/modules/booking/services/bookingService');
  const copy = new Module(file, module);
  copy.filename = file;
  copy.paths = Module._nodeModulePaths(path.dirname(file));
  copy._compile(source, file);
  return copy.exports;
}

const timezone = 'Asia/Colombo';
const date = '2090-03-01';
const at = time => new Date(date + 'T' + time + ':00+05:30');
const podId = '11111111-1111-4111-8111-111111111111';
const durationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const all = [0,1,2,3,4,5,6];
const rule = (id, price, start, end, days = all) => ({
  id, rule_name:id, applicable_days:days, price_per_hour:price,
  is_default:!start, start_time:start, end_time:end,
});
const rules = [
  rule('base','1000.01'), rule('wed','1800.05','08:13','09:47',[3]),
  rule('peak','2123.45','09:00','10:30'), rule('night','699.99','22:00','01:30'),
  rule('thu','1900.11','01:00','06:00',[4]),
];

function financialEvidence(total, invitees) {
  const shares = splitGroupTotal(toCents(total),'a',invitees);
  const payments = shares.map(({customerId,amountCents}) => ({
    id:customerId, customer_id:customerId, amount:toDecimal(amountCents), paid_at:date,
    payment_gateway:'WALLET', status:'SUCCESS', debit_count:1,
  }));
  const refunds = identifyFunding({ customer_id:'a', booking_type:invitees.length ? 'SHARED' : 'SOLO',
    total_amount:total },payments,['a',...invitees]);
  assert.deepEqual(refunds.map(r=>r.amount), payments.map(p=>p.amount));
  return {shares,payments,refunds};
}

async function evidence(api) {
  const results = [];
  for (let minutes=30; minutes<=180; minutes+=15) {
    for (const time of ['08:12','09:46','23:59']) {
      const quote = api.calculateBookingPricing({startDate:at(time),durationMinutes:minutes,rules,timezone});
      assert.equal(quote.segments.reduce((n,s)=>n+s.durationMinutes,0),minutes);
      if (time==='09:46') assert.deepEqual(quote.segments.slice(0,2).map(s=>s.ruleId),['wed','peak']);
      results.push(quote);
    }
    for (const grid of [10,15,30]) {
      const snapshot = {
        decision:{ at:'2090-02-28T00:00:00Z', version:'8' }, rules:{availabilityIntervalMinutes:grid},
        settings:{ timezone, availability_interval_minutes:grid, changeover_duration_minutes:10 },
        durations:[{ id:durationId, duration_minutes:minutes, display_label:minutes+' min' }],
        pod:{id:podId,status:'AVAILABLE'}, pricingRules:rules,
        operatingHours:[{open_time:'07:00',close_time:'14:00'}], cleaningWindows:[],
        bookings:[['10:30','11:00','11:20'],['12:30','13:00','13:10']].map(([start,end,until])=>({
          status:'CONFIRMED', payment_status:'COMPLETED', start_time:at(start), end_time:at(end), occupied_until:at(until),
        })),
      };
      const now = new Date(snapshot.decision.at);
      const availability = api.getAvailabilitySnapshotResult({date,podId,durationId,snapshot,now});
      const validate = startDate => api.createBookingPriceValidator({startDate,podId,durationId,
        repository:{getAvailabilitySnapshot:async()=>snapshot}})({...snapshot,databaseNow:now});
      const booking = await validate(new Date(availability.slots[0].startTime));
      assert.equal(booking.totalAmount,availability.slots[0].price);
      assert.deepEqual(booking.pricingSegments,availability.slots[0].pricingSegments);
      if (minutes===30) await assert.rejects(validate(at('11:00')),{statusCode:409});
      results.push({availability,booking,solo:financialEvidence(booking.totalAmount,[]),
        group:financialEvidence(booking.totalAmount,['c','b'])});
    }
  }
  return results;
}

test('exact pre-optimization prices, slots, booking snapshots, shares and refund inputs', async () => {
  const actual = await evidence(service);
  if (process.env.M026_REFERENCE) assert.deepEqual(actual,await evidence(reference()));
  assert.equal(hash(JSON.stringify(actual)), 'c05b6a7ce9b0e1df7f07a7ae06daa6065c5db4c0c0fa06d9b63619435404d5bd');
});
