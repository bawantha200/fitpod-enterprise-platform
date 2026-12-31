const { randomUUID } = require('node:crypto');
const duration = randomUUID();
const base = {
  id:randomUUID(), change:randomUUID(), version:'1', type:'BASELINE', schema:1,
  recorded:'2025-01-01T00:00:00.000000Z', activation:'2025-01-01T00:00:00.000000Z',
  changes:{
    availabilityIntervalMinutes:15, changeoverDurationMinutes:15, soloHoldMinutes:5,
    groupSharedDeadlineMinutes:5, paidCancellationWindowMinutes:60, maxAdvanceBookingDays:null,
    hours:Object.fromEntries(Array.from({length:7},(_,i) => [i,[['04:00','23:30']]])),
    durations:{[duration]:{minutes:60,active:true,order:1}}, cleaning:{}, exceptions:{}
  }
};
module.exports = { base, duration };
