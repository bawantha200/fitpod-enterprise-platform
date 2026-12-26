import test from 'node:test';
import assert from 'node:assert/strict';
import {rulesApi,sameRevision,errorText} from '../src/admin/features/booking-rules/services/bookingRulesApi.js';
import {delta,replacement,validate,periodError,formatValue,localDay,nextDay,podSectionUpdate,normalizePeriod,formatClock,formatPeriod} from '../src/admin/features/booking-rules/models/bookingRules.js';
import {adminWorkspaces,findAdminNavItem} from '../src/admin/layout/adminMenu.js';

const version='9223372036854775807';
const base={durations:{one:{minutes:60,active:true,order:1}},
  hours:Object.fromEntries(Array.from({length:7},(_,i)=>[i,[]])),cleaning:{},exceptions:{},maxAdvanceBookingDays:null};
test('pod section saves send only section edits in the full configuration document', () => {
  const draft = structuredClone(base);
  draft.hours[1] = [['08:00', '24:00']];
  draft.cleaning.one = { weekday: 1, period: ['12:00', '13:00'], active: true };
  draft.changeoverDurationMinutes = 20;
  draft.exceptions['2091-04-14'] = { period: null, reason: 'Holiday' };
  const fields = {
    'operating-hours': ['hours'],
    'cleaning-management': ['cleaning', 'changeoverDurationMinutes'],
    'schedule-exceptions': ['exceptions'],
  };
  for (const [section, expected] of Object.entries(fields)) {
    const { configuration, pending, dirty } = podSectionUpdate(section, base, draft);
    assert.equal(dirty, true);
    assert.deepEqual(Object.keys(delta(base, configuration)).sort(), expected.sort());
    assert.deepEqual({ ...configuration, ...pending }, draft);
  }
  assert.equal(podSectionUpdate('general-rules', base, draft).dirty, false);
});
test('database time precision hydrates without changing day semantics and uses one display format', () => {
  assert.deepEqual(normalizePeriod(['04:00:00', '24:00:00']), ['04:00', '24:00']);
  assert.deepEqual(normalizePeriod(['23:30:30', '24:00']), ['23:30:30', '24:00']);
  assert.equal(formatClock('04:00'), '04:00 AM');
  assert.equal(formatClock('12:30'), '12:30 PM');
  assert.equal(formatClock('00:00'), '12:00 AM');
  assert.equal(formatClock('24:00'), '12:00 AM (End of day)');
  assert.equal(formatPeriod(['13:00', '24:00']), '01:00 PM – 12:00 AM (End of day)');
});
test('Gym owns the protected settings destination',()=>{
  assert.equal(findAdminNavItem('/admin/booking-rules').workspace,'gym');
  assert.deepEqual(adminWorkspaces.gym.menu.map(item=>item.label),[
    'Gym Dashboard','Booking Management','Pod Management','Access Management','Booking Pricing','Booking Settings','Gym Reports',
  ]);
});
test('sparse amendments preserve stable identities, zero-day horizon and numeric minutes',()=>{
  const draft=structuredClone(base);
  draft.durations.one.order=2;
  draft.maxAdvanceBookingDays=0;
  const edits=delta(base,draft);
  assert.deepEqual(edits,{durations:{one:{order:2}},maxAdvanceBookingDays:0});
  assert.deepEqual(replacement({durations:{one:{active:true}},hours:{0:[]}},edits),
    {durations:{one:{active:true,order:2}},hours:{0:[]},maxAdvanceBookingDays:0});
  assert.equal(formatValue('maxAdvanceBookingDays',null),'Unlimited');
  assert.equal(formatValue('maxAdvanceBookingDays',0),'Today only');
});
test('midnight, fixed exceptions and validation',()=>{
  assert.equal(localDay('2026-12-31T18:30:00.000000Z'),'2027-01-01');
  assert.equal(nextDay('2028-02-28'),'2028-02-29');
  assert.ok(periodError([['11:00','14:00'],['13:00','15:00']]));
  assert.ok(periodError([['23:00','01:00']]));
  assert.equal(periodError([['12:00','24:00'],['08:00','12:00']]),'');
  const draft=structuredClone(base);
  draft.durations.one.active=false;
  draft.exceptions['2028-03-02']={period:null,reason:'Holiday'};
  const errors=validate(draft,delta(base,draft),'2028-03-03','2028-02-29');
  assert.ok(errors.durations && errors['2028-03-02']);
  assert.ok(validate(draft,delta(base,draft),'','2028-02-29').date);
});
test('session adapter routes all twelve contracts and fails closed without readiness',async()=>{
  const calls=[];
  const api=rulesApi(async input=>{calls.push(input);return {data:{success:true,data:{revision:version}}};});
  await api.current();await api.effective('2090-01-01');await api.durations('2090-01-01');
  await api.exceptions('2090-01-01',1);await api.scheduled(1);await api.scheduledDetail('chain');
  await api.history(2);await api.historyDetail('event');
  const draft={id:'request',change:'chain',expectedVersion:version,type:'PUBLISH',changes:{maxAdvanceBookingDays:0}};
  await api.preview(draft);
  await assert.rejects(api.commit(draft,{revision:version,publicationEnabled:false}));
  assert.equal(calls.length,9);
  const reviewed={advisory:true,revision:version,activation:'IMMEDIATE',publicationEnabled:true,conflictCount:0,unresolvedCommitments:false};
  await assert.rejects(api.commit(draft,{...reviewed,conflictCount:1}));
  await assert.rejects(api.commit(draft,{...reviewed,unresolvedCommitments:true}));
  await assert.rejects(api.commit(draft,{...reviewed,activation:'2090-01-01'}));
  await api.commit(draft,reviewed);
  await api.commit({...draft,type:'REPLACE',previous:'event',effectiveDate:'2090-01-01'},
    {...reviewed,activation:'2090-01-01'});
  await api.commit({id:'request',change:'chain',type:'CANCEL',previous:'event',expectedVersion:version},reviewed);
  assert.deepEqual(calls.map(c=>c.method+' '+c.path.slice('/booking-rules'.length)),[
    'GET ','GET /effective','GET /durations','GET /exceptions','GET /scheduled','GET /scheduled/chain',
    'GET /history','GET /history/event','POST /preview','POST /publish','PATCH /scheduled/chain','POST /scheduled/chain/cancel']);
  assert.deepEqual(calls[11].data,{id:'request',expectedVersion:version,previous:'event'});
});
test('stale revisions and session failures never show raw errors',()=>{
  assert.throws(()=>sameRevision({revision:version},{revision:'9223372036854775806'}),{status:409});
  assert.throws(()=>sameRevision({revision:Number(version)}),{status:409});
  for(const status of [400,401,403,404,409,413,422,429,503,500]){
    assert.doesNotMatch(errorText({status,message:'sensitive'}),/sensitive/);
  }
});
