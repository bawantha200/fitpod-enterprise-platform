const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { base, duration } = require('./fixtures/bookingTimeline');
const { timeline, midnight } = require('../src/modules/booking/services/bookingConfigurationResolver');
const { impact } = require('../src/modules/booking/services/bookingRulesImpactService');
const { publish } = require('../src/modules/booking/services/bookingConfigurationPublication');

const at = '2026-06-01T00:00:00.000001Z';
const date = '2026-06-08'; // Monday
const later = '2026-06-15';
const event = (v,changes,when=date,extra={}) => ({
  id:randomUUID(),change:randomUUID(),schema:1,version:String(v),type:'PUBLISH',
  changes,recorded:at,activation:when ? midnight(when) : at,...extra
});
const read = (rows, time=at, version=rows.length) => timeline(rows,{at:time,version:String(version)});
const amend = (prior,changes,type='REPLACE') => event(4,changes,type==='CANCEL'?null:date,
  {change:prior.change,previous:prior.id,type});
const close = {hours:{1:[['04:00','21:00']]}};
const booking = { id:randomUUID(), date, start:'20:00:00.000000', end:'21:15:00.000000',
  until:'2026-06-08T15:45:00.000000Z',status:'CONFIRMED',paid:true,entitlement:60 };

test('baseline only, returned state cannot mutate history', () => {
  const view = read([base]);
  view.resolve(date).hours[1].pop();
  assert.deepEqual(view.resolve(date),base.changes);
});

test('immediate same-day decisions preserve watermark and microsecond visibility', () => {
  const rows = [base,event(2,{soloHoldMinutes:6},null),event(3,{soloHoldMinutes:8},null)];
  assert.equal(read(rows,at,1).resolve(date).soloHoldMinutes,5);
  assert.equal(read(rows,at,2).resolve(date).soloHoldMinutes,6);
  assert.equal(read(rows.reverse()).resolve(date).soloHoldMinutes,8);
  assert.throws(()=>read(rows,'2026-06-01T00:00:00.000000Z'),/INVALID_VISIBILITY/);
});

test('future workout schedule differs from request policy, Colombo midnight and cold restart', () => {
  const rows = [base,event(2,{soloHoldMinutes:8,...close}),event(3,{changeoverDurationMinutes:20},later)];
  const before = read(rows,'2026-06-07T18:29:59.999999Z').resolve(later);
  assert.equal(before.soloHoldMinutes,5);
  assert.deepEqual(before.hours[1],close.hours[1]);
  assert.equal(before.changeoverDurationMinutes,20);
  assert.equal(read(rows,'2026-06-07T18:30:00.000000Z').resolve(date).soloHoldMinutes,8);
  const restarted = read(JSON.parse(JSON.stringify(rows)),'2026-06-14T20:00:00.000000Z');
  assert.equal(restarted.resolve(later).changeoverDurationMinutes,20);
});

test('replace and cancel preserve unrelated later deltas and historic views', () => {
  const first = event(2,close);
  const rows = [base,first,event(3,{changeoverDurationMinutes:30},later)];
  const replacement = amend(first,{hours:{1:[]}});
  assert.deepEqual(read([...rows,replacement]).resolve(later).hours[1],[]);
  const cancelled = [...rows,amend(first,{},'CANCEL')];
  assert.deepEqual(read(cancelled).resolve(later).hours[1],base.changes.hours[1]);
  assert.equal(read(cancelled).resolve(later).changeoverDurationMinutes,30);
  assert.deepEqual(read(cancelled,at,3).resolve(later).hours[1],close.hours[1]);
  assert.throws(()=>read([...rows,{...replacement,recorded:midnight(date)}],midnight(date)),/NOT_EDITABLE/);
});

test('same-date collisions and dependent later invalidation rejected', () => {
  assert.throws(()=>read([base,event(2,close),event(3,close)]),/COMPETING_CHANGE/);
  const add = event(2,{durations:{[randomUUID()]:{active:true,minutes:75,order:2}}});
  const rows = [base,add,event(3,{durations:{[duration]:{active:false}}},later)];
  assert.doesNotThrow(()=>read(rows));
  assert.throws(()=>read([...rows,amend(add,{},'CANCEL')]),/LAST_ACTIVE/);
});

test('missing baseline, invalid schedules, unknown and unqualified payloads fail closed', () => {
  assert.throws(()=>read([]));
  assert.throws(()=>read([{...base,changes:{}}]));
  for (const changes of [{unknown:1},{hours:{1:[['09:00','11:00'],['10:00','13:00']]}},
    {soloHoldMinutes:3},{availabilityIntervalMinutes:5},{changeoverDurationMinutes:0},
    {durations:{[duration]:{minutes:75}}}]) assert.throws(()=>read([base,event(2,changes)]));
  assert.throws(()=>read([base,{...event(2,close),schema:2}]));
  assert.throws(()=>read([base,event(2,close,null)]));
});

test('issued occupancy controls conflicts; no booking-free day needed; later override respected', () => {
  const rows = [base,event(2,{hours:{1:[['04:00','23:00']]}},later)];
  const result = impact(rows,event(3,close),[booking,{...booking,date:'2026-06-09'},
    {...booking,date:later}]);
  assert.equal(result.issues.length,1);
  assert.equal(result.earliestSafeDate,'2026-06-09');
  assert.equal(impact([base],event(2,close),[{...booking,end:'21:00:00.000000'}]).issues.length,0);
  assert.equal(impact([base],event(2,{changeoverDurationMinutes:45}),[booking]).issues.length,0);
});

test('fixed holidays never moved; legacy unknown commitments fail closed', () => {
  const holiday = event(2,{exceptions:{[date]:{period:null,reason:'holiday'}}});
  assert.equal(impact([base],holiday,[booking]).earliestSafeDate,null);
  const legacy = impact([base],event(2,close),[{...booking,until:null}]);
  assert.equal(legacy.issues[0].code,'UNRESOLVED_COMMITMENT');
  assert.equal(legacy.earliestSafeDate,null);
});

test('holds, second round, pending verification and completed cleaning remain protected', () => {
  const pending = {...booking,status:'PENDING',hold:booking.until};
  const group = {...pending,group:true,review:booking.until,invitation:at,shared:false};
  const rows = [pending,group,{...pending,hold:at,verifying:true},{...booking,status:'COMPLETED'},
    {...pending,hold:at},{...booking,status:'CANCELLED'}];
  assert.equal(impact([base],event(2,close),rows).issues.length,4);
});

test('cancelling an extension with bookings blocks publication', () => {
  const extension = event(2,{hours:{1:[['04:00','24:00']]}});
  const rows = [base,extension,event(3,{soloHoldMinutes:7},later)];
  const report = impact(rows,amend(extension,{},'CANCEL'),[{...booking,end:'23:45:00.000000'}]);
  assert.equal(report.issues.length,1);
  assert.equal(report.earliestSafeDate,null);
});

test('production publication rejects before touching a client', async () => {
  await assert.rejects(publish(null,{},{}),/PUBLICATION_DISABLED/);
});

test('stable duration identities survive replacement and disjoint patches', () => {
  const id = randomUUID();
  const first = event(2,{durations:{[id]:{minutes:75,active:true,order:2}}});
  const rows = [base,first,event(3,{durations:{[id]:{order:3}}},later)];
  assert.throws(()=>read([...rows,amend(first,{durations:{[id]:{minutes:90,active:true,order:2}}})]),/ID_REUSED/);
  assert.throws(()=>read([...rows,amend(first,{},'CANCEL')]));
  assert.equal(read(rows).resolve(later).durations[id].order,3);
});

test('same-day disjoint edits coexist and grandfather interval/duration commitments', () => {
  const rows = [base,event(2,{availabilityIntervalMinutes:30})];
  const edit = event(3,{durations:{[duration]:{active:false},[randomUUID()]:{minutes:75,active:true,order:2}}});
  assert.deepEqual(impact(rows,edit,[booking]).issues,[]);
});

test('mixed occupancy uses issued end times even after global buffer decreases', () => {
  const rows = [base,event(2,{changeoverDurationMinutes:5})];
  const edit = event(3,{cleaning:{[randomUUID()]:{weekday:1,active:true,period:['21:10','21:30']}}});
  const shorter = {...booking,id:randomUUID(),end:'21:10:00.000000',until:'2026-06-08T15:40:00.000000Z'};
  const result = impact(rows,edit,[shorter,booking]);
  assert.deepEqual(result.issues.map(i=>i.id),[booking.id]);
  assert.equal(result.earliestSafeDate,'2026-06-09');
});

test('earliest candidate cannot jump past a later override and undo it', () => {
  const rows = [base,event(2,{hours:{1:[]}},'2026-06-09')];
  assert.equal(impact(rows,event(3,close),[booking]).earliestSafeDate,null);
});
