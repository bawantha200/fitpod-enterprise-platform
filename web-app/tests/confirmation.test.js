import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmationState, destinations, paymentHandoff } from '../src/customer/features/bookings/models/confirmation.js';

const id = 'a50cd280-3430-4652-bbaa-a02eb8cf4c36';
const hold = { id, is_organizer:true, booking_type:'SOLO', status:'PENDING', payment_status:'PENDING',
  server_now:'2026-12-21T06:00:00Z', hold_expires_at:'2026-12-21T06:05:00Z',
  pod_id:'pod', start_time:'2026-12-21T08:00:00Z', end_time:'2026-12-21T09:00:00Z' };
const paid = { ...hold, status:'CONFIRMED', payment_status:'COMPLETED' };

test('only an owned confirmed and paid individual booking can render confirmation',()=>{
  assert.equal(confirmationState(paid,id),'confirmed');
  for (const change of [{id:'bad'}, {is_organizer:false}, {is_organizer:undefined}, {booking_type:'SHARED'},
    {status:'COMPLETED'}, {payment_status:'SUCCESS'}, {payment_status:'PENDING'}, {status:'PENDING'}]) {
    assert.notEqual(confirmationState({...paid,...change},id),'confirmed');
  }
  assert.equal(confirmationState({...paid,status:'CANCELLED'},id),'cancelled');
});

test('unpaid, processing and expired reservations remain distinct using server time',()=>{
  assert.equal(confirmationState(hold,id),'unpaid');
  assert.equal(confirmationState({...hold,viewer_payment_status:'PENDING'},id),'pending');
  assert.equal(confirmationState({...hold,viewer_payment_status:'SUCCESS'},id),'unconfirmed');
  assert.equal(confirmationState(hold,id,300000),'expired');
  assert.equal(confirmationState({...hold,status:'EXPIRED'},id),'expired');
  assert.equal(confirmationState({...hold,server_now:null},id),'unconfirmed');
});

test('payment boundary uses the issued ID, fixed return destinations and an allowlist without amounts or credentials',()=>{
  const link=paymentHandoff({...hold,total_amount:100,price:99,access_passcode:'private',returnTo:'//other'},12);
  const root='/customer/bookings/'+id;
  assert.deepEqual(link,{to:root+'/payment',state:{bookingId:id,status:'PENDING',paymentStatus:'PENDING',
    expiresAt:hold.hold_expires_at,serverNow:hold.server_now,startTime:hold.start_time,endTime:hold.end_time,
    podId:'pod',returnTo:root+'/success',recoverTo:root}});
  assert.equal(paymentHandoff(paid,10),null);
  assert.equal(paymentHandoff(hold,0),null);
  assert.equal(paymentHandoff({...hold,is_organizer:false},10),null);
  assert.equal(paymentHandoff({...hold,id:'../invalid'},10),null);
  assert.deepEqual(destinations,{payment:false,receipt:false});
});
