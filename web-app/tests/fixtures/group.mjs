import { sessionMarker } from './customerSession.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { tomorrow, newBookingFixture } from './newBooking.mjs';

const uuid=n=>'aa51bcf0-bfa4-4781-9687-0000000000'+String(n).padStart(2,'0');
const id=uuid(1), root='/api/group-bookings',pod='bf644012-e119-4189-8769-22a66cc72d2b';
const friends=['Anika','Sahan','Ravi','Nadia'].map((name,i)=>({name,id:uuid(11+i)}));
const names=['Maya','Anika','Sahan'];
const iso=m=>new Date(Date.now()+60000*m).toISOString();
const start=tomorrow+'T18:00:00+05:30';
export const dashboard='/customer/bookings/'+id+'/group';
let mode='initial', actor=0, sent, writes=0;
const deadline=iso(5);
function group() {
  const second=['revised','processing','settled','cancelled'].includes(mode);
  const paid=mode==='settled';
  const expired=mode==='expired';
  const until=expired?iso(-2):deadline;
  const participants=names.map((name,i)=>({customer_id:uuid(10+i),invitation_id:uuid(20+i),name,
    split_amount:second ? (i===2?'0.00':'1625.00') : i===0?'1083.34':'1083.33',
    status:second && i===2?'DECLINED':paid?'PAID':expired?'EXPIRED':mode==='processing'||(!second && (i===0 || (i===1 && mode==='accepted')))?'ACCEPTED':'PENDING'}));
  const me=participants[actor];
  return {id,pod_id:pod,pod_name:'FitPod 01',pod_location:'Colombo',organizer_name:'Maya',customer_id:uuid(10),
    booking_type:'SHARED',start_time:new Date(start).toISOString(),end_time:new Date(Date.parse(start)+3600000).toISOString(),
    status:paid?'CONFIRMED':expired?'EXPIRED':mode==='cancelled'?'CANCELLED':'PENDING',payment_status:paid?'COMPLETED':'PENDING',
    total_amount:'3250.00',server_now:iso(0),hold_expires_at:until,is_expired:expired,participants,
    groupState:paid?'COMPLETED':mode==='processing'?'PROCESSING':'INVITING',
    workflow:{protocol_version:2,phase:paid?'SETTLED':mode==='cancelled'?'CANCELLED':'INVITING',round_number:second?2:1,
      cancellation_reason:mode==='cancelled'?'A participant rejected the updated request.':null,
      participants:participants.map((p,i)=>({id:p.invitation_id,original_share:i?'1083.33':'1083.34',
        removed_reason:i===2&&second?'REJECTED':null}))},
    viewer:{customerId:me.customer_id,isOrganizer:actor===0,invitationId:me.invitation_id,deadline:until,
      canCancelInvitations:actor===0&&!second,invitationStatus:me.status,actionable:me.status==='PENDING',
      walletEligible:true,splitAmount:me.split_amount}};
}

export async function groupFixture(req,res,path) {
  const reply=(data,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({success:status===200,data}));
  };
  if(req.headers.authorization!=='Bearer ' + sessionMarker)return reply(null,401);
  if(path==='/api/pods')return reply([{id:pod,name:'FitPod 01',capacity:4,isAvailable:true,location:'Colombo'}]);
  if(['/api/bookings/durations','/api/bookings/availability'].includes(path))return newBookingFixture(req,res,path);
  const g=group();
  if(path==='/api/bookings/my')return reply({bookings:mode==='creation'?[]:[{...g,is_organizer:actor===0,viewer_share:g.viewer.splitAmount}]});
  if(path==='/api/bookings/'+id)return reply({...g,is_organizer:actor===0,viewer_payment_status:'SUCCESS',access_passcode:'123456',
    access_passcode_status:'ACTIVE',passcode_valid_from:g.start_time,passcode_valid_until:g.end_time});
  if(path===root+'/invitations')return reply([{...g,booking_id:id,invitation_id:g.viewer.invitationId,
    booking_status:g.status,invitation_status:g.viewer.invitationStatus,split_amount:g.viewer.splitAmount,
    participant_count:3,group_round:g.workflow.round_number,actionable:g.viewer.actionable}]);
  if(path===root+'/'+id || path===root+'/invitations/'+g.viewer.invitationId) {
    if(mode==='denied')return reply(null,403);
    if(mode==='failure')return reply(null,503);
    return reply(g);
  }
  if(path===root+'/capabilities')return reply({twoRounds:true});
  if(path===root+'/friends')return reply(friends);
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const body=raw?JSON.parse(raw):{};
  if(path===root+'/friends/eligibility'){
    const n=body.selectedFriendIds.length+1;
    return reply({friends:friends.map((p,i)=>({...p,available:i!==3})),totalCents:325000,participantCount:n,
      organizerShareCents:[0,325000,162500,108334,81250][n],organizerAvailable:true,requestKey:uuid(30+n)});
  }
  writes++;
  if(path===root){
    assert.equal(body.amountCents,108334);
    assert.deepEqual(body.inviteeCustomerProfileIds,[uuid(11),uuid(12)]);
    assert.equal(body.requestKey,uuid(33));
    if(!sent){sent=body;return reply(null,500);}
    assert.deepEqual(body,sent);
    mode='initial';
    return reply({booking:g,replayed:true});
  }
  if(path===root+'/'+id+'/invitations/respond'){
    assert.equal(body.round,g.workflow.round_number);
    assert.ok(g.viewer.actionable);
    if(body.response==='ACCEPTED'){
      assert.equal(body.amountCents,body.round===1?108333:162500);
      mode=body.round===1?'accepted':'processing';
    } else {
      assert.equal(body.response,'DECLINED');
      assert.equal(body.amountCents,undefined);
      mode=body.round===1?'revised':'cancelled';
    }
    return reply({phase:'INVITING'});
  }
  throw Error('Unexpected API '+path);
}

export async function testGroups({width,send,until,evaluate,origin,directory,slow,size,apiCalls}) {
  const check=selector=>until(()=>evaluate('!!document.querySelector('+JSON.stringify(selector)+')').catch(()=>false),selector);
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const text=word=>until(()=>evaluate('document.body.innerText.includes('+JSON.stringify(word)+')').catch(()=>false),word);
  const shot=async name=>{
    await wait(220);
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
    const photo=await send('Page.captureScreenshot',{format:'jpeg',quality:90});
    await writeFile(join(directory,name+'.jpg'),Buffer.from(photo.data,'base64'));
  };
  const go=async path=>{
    const old=await evaluate('performance.timeOrigin');
    await send('Page.navigate',{url:origin+path});
    await until(async()=>(await evaluate('performance.timeOrigin').catch(()=>0))>old,path);
  };
  const refresh=async()=>{
    const old=await evaluate('performance.timeOrigin');
    await send('Page.reload',{ignoreCache:true});
    await until(async()=>(await evaluate('performance.timeOrigin').catch(()=>0))>old,'refresh');
  };
  assert.deepEqual(apiCalls,[root+'/'+id]);
  await check('.gb-person .gb-danger');
  await shot('organizer');
  if(slow)return;
  await click('.gb-person .gb-danger');
  await check('.gb-consent');
  await shot('remove');
  await click('.gb-consent button:last-child');
  mode='creation';
  await go('/customer/booking/new?type=group&date='+tomorrow+'&start=1080&length=60');
  await check('.nb-grid .nb-cta:enabled');
  await click('.nb-grid .nb-cta');
  await check('.gb-friends button:enabled');
  assert.deepEqual(await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('.gb-setup .gb-primary:disabled'));
    return [style.color, style.backgroundColor, style.opacity];
  })()`), ['rgb(0, 0, 0)', 'rgb(136, 136, 136)', '1']);
  await evaluate(`(()=>{const input=document.querySelector('.gb-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Anik');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await until(()=>evaluate('document.querySelectorAll(".gb-friends button").length===1'),'friend search');
  await click('.gb-friends button:first-child');
  await evaluate(`(()=>{const input=document.querySelector('.gb-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await check('.gb-friends button:nth-child(2):enabled');
  await click('.gb-friends button:nth-child(2)');
  await check('.gb-setup .gb-primary:enabled');
  assert.ok(await evaluate('document.querySelector(".gb-friends button:last-child").disabled'));
  await shot('selection');
  await click('.gb-setup .gb-primary');
  await text('Confirm & Send Invitations');
  await shot('review');
  if(![390,1440].includes(width))return;
  await evaluate('const submit=document.querySelector(".gb-setup .gb-primary"); submit.click();submit.click()');
  await check('.gb-reconcile');
  assert.equal(writes,1);
  await refresh();
  await check('.gb-reconcile');
  await shot('uncertain');
  await click('.gb-reconcile button');
  await check('.gb-timer');
  assert.equal(writes,2);
  await go('/customer/invitations?tab=sent');
  await check('.gb-cards a');
  await shot('outgoing');
  actor=1;
  await click('.gb-tabs a:first-child');
  await check('.gb-cards a');
  await shot('incoming');
  await click('.gb-cards a');
  await check('.gb-primary');
  await shot('invite');
  await evaluate('history.back()');
  await check('.gb-cards a');
  await evaluate('history.forward()');
  await check('.gb-primary');
  if(width===390){await size(844,390);await wait(350);await shot('landscape');await size(390,844);}
  await click('.gb-primary');
  await check('.gb-consent');
  await shot('accept');
  await evaluate('const agree=document.querySelector(".gb-consent .gb-primary"); agree.click();agree.click()');
  await text('Your response · Accepted');
  assert.equal(writes,3);
  actor=2;
  await go('/customer/invitations/'+uuid(22));
  await check('.gb-danger');
  await click('.gb-danger');
  await check('.gb-consent');
  await click('.gb-consent .gb-danger');
  await text('Revised consent');
  assert.equal(writes,4);
  actor=0;
  await go(dashboard);
  await text('Accept updated share');
  await shot('revised');
  await evaluate('window.scrollTo({top:document.body.scrollHeight,behavior:"instant"})');
  await shot('new-share');
  await click('.gb-primary');
  await check('.gb-consent');
  await shot('consent');
  await click('.gb-consent .gb-primary');
  await text('Settlement pending');
  await shot('processing');
  assert.equal(writes,5);
  mode='settled';
  await click('.gb-refresh');
  await text('View confirmation');
  await evaluate("document.querySelector('a.gb-primary').scrollIntoView({block:'center'})");
  assert.deepEqual(await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('a.gb-primary'));
    return [style.color, style.backgroundColor];
  })()`), ['rgb(0, 0, 0)', 'rgb(182, 255, 0)']);
  await shot('settled');
  await click('.gb-primary');
  await check('.bc-session');
  assert.equal(await evaluate('location.pathname'), '/customer/bookings/'+id+'/success');
  await text('Your group is booked.');
  assert.equal(await evaluate('document.body.innerText.includes("View Access Pass")'),false);
  await shot('confirmation');
  for(const [state,word] of [['expired','Expired'],['cancelled','A participant rejected'],['failure','Could not load'],['denied','unavailable for your account']]){
    mode=state;
    await go(dashboard);
    await text(word);
    await shot(state);
  }
}
