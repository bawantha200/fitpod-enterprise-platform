import { sessionMarker } from './customerSession.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const id='a50cd280-3430-4652-bbaa-a02eb8cf4c36';
const detail='/customer/bookings/'+id;
export const success=detail+'/success';
let mode='confirmed';
const iso=minutes=>new Date(Date.now()+minutes*60000).toISOString();
export function confirmationFixture(req,res,path) {
  const reply=(data,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({data,success:status===200}));
  };
  assert.equal(req.method,'GET');
  if(req.headers.authorization!=='Bearer ' + sessionMarker) return reply(null,401);
  if(path==='/api/group-bookings/invitations') return reply([]);
  if(path!=='/api/bookings/my' && path!=='/api/bookings/'+id) return reply(null,404);
  if(mode==='denied') return reply(null,403);
  if(mode==='error') return reply(null,503);
  const booking={id,is_organizer:true,booking_type:'SOLO',pod_name:'FitPod 01',pod_location:'Colombo',
    start_time:iso(1440),end_time:iso(1530),server_now:iso(0),payment_status:'COMPLETED',status:'CONFIRMED',
    total_amount:'3250.00',created_at:iso(-15)};
  if(mode==='cancelled') booking.status='CANCELLED';
  if(['unpaid','pending','expired'].includes(mode)) Object.assign(booking,{
    status:'PENDING',payment_status:'PENDING',hold_expires_at:iso(mode==='expired'?-1:8),
    viewer_payment_status:mode==='pending'?'PENDING':null,
  });
  if(path==='/api/bookings/my') return reply({bookings:[booking]});
  if(mode==='confirmed') Object.assign(booking,{access_passcode_status:'ACTIVE',access_passcode:'123456',
    passcode_valid_until:booking.end_time,passcode_mode:'DEMO_ONLY',paid_cancellation:{
      refund_processing:'WALLET_CREDIT_ON_CONFIRM',deadline:iso(60),server_now:iso(0),expected_refund:{amount:'3250.00',currency:'LKR',destination:'FITPOD_WALLET'},
    }});
  return reply(booking);
}

export async function checkConfirmation({width,send,until,evaluate,origin,directory,apiCalls,slow}) {
  const check = selector=>until(()=>evaluate('!!document.querySelector('+JSON.stringify(selector)+')').catch(()=>false),selector);
  const click = selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const capture = async name=>{
    const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:90});
    await writeFile(join(directory,name+'.jpg'),Buffer.from(shot.data,'base64'));
  };
  assert.deepEqual(apiCalls,['/api/bookings/'+id]);
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".bc-actions a[href$=receipt]"), a => [a.textContent.trim(), a.pathname])'),
    [['View Receipt', detail + '/receipt']]);
  await evaluate('window.scrollTo({top:document.body.scrollHeight,behavior:"instant"})');
  await capture('actions');
  if(slow || ![390,1440].includes(width)) return;
  const visit=async next=>{
    mode=next;
    const old=await evaluate('performance.timeOrigin');
    await send('Page.navigate',{url:origin+success+'?paid=true&amount=1&mode='+next});
    await until(async()=> (await evaluate('performance.timeOrigin').catch(()=>0))>old,'navigation');
    await check('.bc[data-state='+next+']');
    assert.equal(await evaluate('!!document.querySelector(".bc-session")'),false);
    await capture(next);
  };
  for(const next of ['error','denied','cancelled','expired','unpaid','pending']) await visit(next);
  mode='confirmed';
  await click('.bc-status button');
  await check('.bc-session');
  assert.ok(await evaluate('document.querySelector(".bc-session").innerText.includes("3,250")'));
  const before = await evaluate('performance.timeOrigin');
  await send('Page.reload',{ignoreCache:true});
  await until(async()=> (await evaluate('performance.timeOrigin').catch(()=>0))>before,'confirmation refresh');
  await check('.bc-session');
  await click('.bc-main');
  await check('#access-pass [data-status=ACTIVE]');
  await check('.bk-details .bk-countdown');
  assert.equal(await evaluate('location.pathname'),detail);
  await evaluate('history.back()');
  await check('.bc-session');
  await click('.bc-home');
  await check('a[href="'+detail+'"]');
  await click('nav a[href="/customer/bookings"]');
  await check('.bk-card [data-status=CONFIRMED]');
  await check('.bk-card [data-status=PAID]');
  assert.ok(await evaluate('document.querySelector(".bk-card").innerText.includes("FitPod 01")'));
  await click('nav a[href="/customer/booking/new"]');
  await check('.nb-grid');
  await until(()=>evaluate('!document.body.innerText.includes("Checking temporary reservations")'),'hold recovery');
  assert.equal(await evaluate('!!document.querySelector("[role=timer]")'),false);
  await evaluate('localStorage.clear();history.pushState({}, "", '+JSON.stringify(success)+');window.dispatchEvent(new PopStateEvent("popstate"))');
  await check('#login-email');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("next")'),success);
}
