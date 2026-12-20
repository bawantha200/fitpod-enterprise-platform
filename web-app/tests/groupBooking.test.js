import test from 'node:test';
import assert from 'node:assert/strict';
import { actionRequest, amountCents, creationBody, ownerGroups, permissions, phase, settled, timer } from '../src/customer/features/group-booking/models/group.js';
import { confirmationState } from '../src/customer/features/bookings/models/confirmation.js';
import { accessStatus } from '../src/customer/features/bookings/models/booking.js';

const uuid=n=>'aa51bcf0-bfa4-4781-9687-00000000000'+n;
const id=uuid(1);
const g={id,booking_type:'SHARED',customer_id:uuid(2),status:'PENDING',payment_status:'PENDING',
  server_now:'2026-12-22T10:00:00Z',hold_expires_at:'2026-12-22T10:05:00Z',
  workflow:{round_number:1,protocol_version:2,phase:'INVITING'},
  participants:[{customer_id:uuid(2),status:'ACCEPTED',invitation_id:uuid(3)},
    {customer_id:uuid(4),status:'PENDING',invitation_id:uuid(5)}],
  viewer:{isOrganizer:false,customerId:uuid(4),actionable:true,invitationStatus:'PENDING',splitAmount:'103.07',walletEligible:true}};
const owner={...g,viewer:{...g.viewer,customerId:uuid(2),isOrganizer:true,canCancelInvitations:true}};
const roundTwo={...owner,workflow:{...g.workflow,round_number:2}};
test('eligibility uses exact server quote, capacity and unique selected profile IDs',()=>{
  const slot={podId:id,durationId:uuid(2),startTime:g.server_now};
  const q={participantCount:2,organizerAvailable:true,organizerShareCents:12345,requestKey:uuid(7),friends:[{id:uuid(4),available:true}]};
  const body=creationBody(slot,[uuid(4)],q,2);
  assert.deepEqual(body,{...slot,inviteeCustomerProfileIds:[uuid(4)],amountCents:12345,requestKey:uuid(7)});
  assert.equal(creationBody(slot,[uuid(4)],q,1),null);
  assert.equal(creationBody(slot,[uuid(4),uuid(4)],{...q,participantCount:3},3),null);
  for(const change of [{friends:[]},{organizerAvailable:false},{requestKey:''},{participantCount:3}])
    assert.equal(creationBody(slot,[uuid(4)],{...q,...change},3),null);
});
test('responses bind exact cents and round, ineligible customers may only decline',()=>{
  assert.equal(amountCents('1.2'),120);
  assert.equal(amountCents('1.001'),null);
  assert.deepEqual(actionRequest(g,'ACCEPTED',0)[1],{response:'ACCEPTED',round:1,amountCents:10307});
  const blocked={...g,viewer:{...g.viewer,walletEligible:false}};
  assert.throws(()=>actionRequest(blocked,'ACCEPTED',0));
  assert.deepEqual(actionRequest(blocked,'DECLINED',0)[1],{response:'DECLINED',round:1});
  assert.throws(()=>actionRequest({...g,viewer:{...g.viewer,invitationStatus:'ACCEPTED'}},'ACCEPTED',0));
});
test('organizer may remove only pending round-one invites, no participant cancellation',()=>{
  assert.throws(()=>actionRequest(g,'cancel',0));
  assert.throws(()=>actionRequest(g,uuid(5),0));
  assert.throws(()=>actionRequest(owner,uuid(3),0));
  assert.match(actionRequest(owner,uuid(5),0)[0],/invitations\/.+\/cancel$/);
  assert.throws(()=>actionRequest(roundTwo,uuid(5),0));
  assert.throws(()=>actionRequest({...owner,payhere_order_id:'pending'},'cancel',0));
  assert.equal(ownerGroups([{...owner,is_organizer:true},g]).length,1);
});
test('second consent is explicit, respects legacy review and the shared deadline',()=>{
  assert.throws(()=>actionRequest(owner,'ACCEPTED',0));
  assert.equal(actionRequest(roundTwo,'ACCEPTED',0)[1].round,2);
  for(const change of [{phase:'REVIEW'},{legacy_round_two:true},{ready_at:g.server_now}])
    assert.equal(permissions({...roundTwo,workflow:{...roundTwo.workflow,...change}},0).accept,false);
  assert.equal(timer(g,0),'00:05:00');
  assert.equal(timer(g,300000),'Deadline passed');
  assert.throws(()=>actionRequest(roundTwo,'ACCEPTED',300000));
  assert.equal(phase({...g,groupState:'PROCESSING'},0),'Settlement pending');
});
test('paid group membership, settled workflow and authorized customer read are required',()=>{
  const paid={...g,status:'CONFIRMED',payment_status:'COMPLETED',workflow:{...g.workflow,phase:'SETTLED'},
    participants:g.participants.map(p=>({...p,status:'PAID'}))};
  const booking={...paid,is_organizer:false,viewer_payment_status:'SUCCESS'};
  assert.ok(settled(paid));
  assert.equal(confirmationState(booking,id,0,paid),'confirmed');
  assert.equal(confirmationState({...booking,viewer_payment_status:'PENDING'},id,0,paid),'denied');
  for(const group of [g,{...paid,workflow:g.workflow},{...paid,participants:g.participants}])
    assert.notEqual(confirmationState(booking,id,0,group),'confirmed');
  const pass={...booking,access_passcode:'hidden',access_passcode_status:'ACTIVE',passcode_valid_from:g.server_now,passcode_valid_until:g.hold_expires_at};
  assert.equal(accessStatus(pass,Date.parse(g.server_now)-1),'UNAVAILABLE');
  assert.equal(accessStatus(pass,Date.parse(g.server_now)),'ACTIVE');
  assert.equal(accessStatus(pass,Date.parse(g.hold_expires_at)),'EXPIRED');
});
