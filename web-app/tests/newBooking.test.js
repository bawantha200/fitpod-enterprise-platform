import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexAvailability, validDay, plannerLink, remaining, reservationBody } from '../src/customer/features/new-booking/models/availability.js';

const podId = 'c484a016-dcb7-4f42-91ac-e67cb54a830a';
const durationId = 'f3fea41a-300b-40dd-93b8-a3086442b681';
const date = '2030-03-02';
const startTime = date+'T01:00:00.000Z';
const endTime = date+'T02:00:00.000Z';
const slot = { startTime, endTime, price:2750, currency:'LKR', pricingSegments:[{ruleName:'Peak',amount:2750}] };
const response = { date, podId, durationId, slots:[slot], durationMinutes:60,
  timezone:'Asia/Colombo', availabilityIntervalMinutes:15, changeoverDurationMinutes:10,
  operatingHours:[{openTime:'06:00:00',closeTime:'08:00:00'}] };
const schedule = changes => indexAvailability([{...response,...changes}],date,podId,[{id:durationId,durationMinutes:60}]);

test('planner preserves date, local minutes and requested duration without accepting a price',()=>{
  assert.equal(plannerLink({date,start:390,length:60,price:1}),'/customer/booking/new?date=2030-03-02&start=390&length=60');
  assert.equal(validDay('2030-02-30','2030-01-01'),false);
  assert.equal(validDay('2029-01-01',date),false);
  assert.equal(validDay(date,date),true);
});

test('only returned starts are available, with the original server price and changeover',()=>{
  const { times, buffer } = schedule();
  assert.equal(buffer,10);
  assert.equal(times.length,8);
  assert.equal(times.filter(([,options])=>options.length).length,1);
  assert.equal(times[2][0],390);
  assert.deepEqual(times[2][1][0].pricingSegments,slot.pricingSegments);
  assert.equal(times[2][1][0].price,2750);
  assert.deepEqual(schedule({operatingHours:[],slots:[]}).times,[]);
});

test('mismatched, missing or malformed availability never produces a selectable session',()=>{
  for(const change of [{date:'2020-01-01'},{podId:'other'},{durationId:'other'},{availabilityIntervalMinutes:0}])
    assert.throws(()=>schedule(change));
  for(const change of [{price:null},{currency:'USD'},{endTime:startTime},{startTime:'invalid'}])
    assert.ok(schedule({slots:[{...slot,...change}]}).times.every(([,options])=>!options.length));
});

test('hold body only contains the requested SOLO session and rejects past starts',()=>{
  const chosen=schedule().times[2][1][0];
  assert.deepEqual(reservationBody(chosen,0),{podId,durationId,startTime,bookingType:'SOLO'});
  assert.throws(()=>reservationBody(chosen,Date.parse(startTime)));
  assert.throws(()=>reservationBody(undefined,0));
});

test('countdown uses server timestamps and never resumes someone else’s, shared or paid booking',()=>{
  const hold={id:podId,booking_type:'SOLO',status:'PENDING',payment_status:'PENDING',
    server_now:startTime,hold_expires_at:endTime,is_organizer:true};
  assert.equal(remaining(hold,1000),3599);
  assert.equal(remaining(hold,3600000),0);
  for(const change of [{is_organizer:false},{booking_type:'SHARED'},{payment_status:'COMPLETED'},
    {status:'CANCELLED'},{server_now:null},{hold_expires_at:'bad'}]) assert.equal(remaining({...hold,...change},0),0);
});
test('a new 45-minute duration carries its original decision into the hold', () => {
  const result = indexAvailability([{...response, selectionKey:'current', durationMinutes:45,
    slots:[{ ...slot, endTime:date+'T01:45:00.000Z' }]}],date,podId,[{id:durationId,durationMinutes:45}]);
  const [selected] = result.times.find(([minute])=>minute===390)[1];
  assert.equal(reservationBody(selected,0).selectionKey,'current');
});
