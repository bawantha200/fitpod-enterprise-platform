import { sessionMarker } from './customerSession.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const podId = 'bf644012-e119-4189-8769-22a66cc72d2b';
const durations = [60,90,120,150,180].map((durationMinutes,i) => ({
  durationMinutes, id:'f3fea41a-300b-40dd-93b8-a3086442b68'+i,
}));
export const tomorrow = new Date(Date.now()+86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Colombo'});
export const state = { posts:0, hold:null, mode:'normal' };
export async function newBookingFixture(req,res,path) {
  function reply(data,status=200) {
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Colombo'});
    const options = path.endsWith('/durations') ? { today, allowed:true, lastDate:null, availabilityIntervalMinutes:15,
      serverNow:new Date().toISOString(), selectionKey:'fixture', date:new URL(req.url,'http://localhost').searchParams.get('date') || today } : undefined;
    res.end(JSON.stringify({success:status<300,data,options}));
  }
  if (path === '/api/pods') return reply([{id:podId,name:'FitPod 01',location:'Colombo',isAvailable:true}]);
  if (path === '/api/bookings/durations') return reply(durations);
  if (path === '/api/bookings/availability') {
    if (state.mode === 'error') return reply(null,503);
    const {date,durationId,podId:requested} = Object.fromEntries(new URL(req.url,'http://localhost').searchParams);
    const { durationMinutes } = durations.find(d=>d.id===durationId);
    assert.equal(requested,podId);
    const slots = [];
    for(let minute=360;minute+durationMinutes+15<=1320;minute+=15) {
      const start = Date.parse(date+'T00:00:00+05:30')+minute*60000;
      if(start<=Date.now() || (minute<870 && minute+durationMinutes+15>720) || state.mode==='empty') continue;
      const price = minute>=1020 ? 3250 : 2175;
      slots.push({ startTime:new Date(start).toISOString(),endTime:new Date(start+durationMinutes*60000).toISOString(),
        currency:'LKR',price,pricingSegments:[{ruleName:minute>=1020?'Peak':'Off-peak',durationMinutes,amount:price}] });
    }
    return reply({selectionKey:"fixture",date,podId,durationId,durationMinutes,timezone:'Asia/Colombo',slots,
      availabilityIntervalMinutes:15,changeoverDurationMinutes:15,operatingHours:[{openTime:'06:00',closeTime:'22:00'}]});
  }
  if(req.headers.authorization!=='Bearer ' + sessionMarker) return reply(null,401);
  if(path==='/api/bookings/my') return reply({bookings:state.hold ? [{...state.hold,server_now:new Date().toISOString()}] : []});
  if(path==='/api/bookings' && req.method==='POST') {
    state.posts++;
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const body=JSON.parse(raw);
    assert.deepEqual(Object.keys(body).sort(),['bookingType','durationId','podId','selectionKey','startTime']);
    assert.equal(body.selectionKey,'fixture');
    assert.equal(body.bookingType,'SOLO');
    assert.equal(body.podId,podId);
    await wait(250);
    if(state.mode==='conflict') return reply(null,409);
    const length=durations.find(d=>d.id===body.durationId).durationMinutes;
    state.hold={id:'a50cd280-3430-4652-bbaa-a02eb8cf4c36',pod_id:podId,pod_name:'FitPod 01',booking_type:'SOLO',is_organizer:true,
      status:'PENDING',payment_status:'PENDING',total_amount:'3350.00',start_time:body.startTime,
      end_time:new Date(Date.parse(body.startTime)+length*60000).toISOString(),server_now:new Date().toISOString(),
      hold_expires_at:new Date(Date.now()+6500).toISOString()};
    return reply({booking:state.hold},201);
  }
  return reply(null,404);
}

export async function runFlow({ evaluate, send, until, capture, width }) {
  const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const waitFor = selector => until(() => evaluate('!!document.querySelector('+JSON.stringify(selector)+')').catch(()=>false),selector);
  const text = str => until(() => evaluate('document.body.innerText.includes('+JSON.stringify(str)+')').catch(()=>false),str);
  const review = '.nb-grid .nb-cta:not(:disabled)';
  await text('3,250');
  await text('90 min');
  assert.ok(await evaluate('document.querySelectorAll(".nb-slots button:disabled").length'));
  assert.equal(state.posts,0);
  await click(review);
  await waitFor('dialog[open]');
  await wait(200);
  await capture('review');
  await click('.nb-dialog > button:last-child');
  await evaluate('document.querySelector("[role=listbox]").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))');
  await text('6:15 PM');
  await click('.nb-length button:first-child');
  await waitFor('.nb-length button:first-child[aria-pressed=true]');
  await click('[aria-label="Next month"]');
  const day = await evaluate('document.querySelector(".phone-calendar button[aria-pressed=false]:not(:disabled)").ariaLabel');
  await click('.phone-calendar button[aria-pressed=false]:not(:disabled)');
  await until(()=>evaluate('location.search.includes("'+day+'")'),'Calendar change');
  await waitFor('.phone-calendar button[aria-pressed=true][aria-label="'+day+'"]');
  async function choose() {
    await waitFor('.nb-slots button:not(:disabled)');
    assert.equal(await evaluate('document.querySelector(".nb-grid .nb-cta").disabled'), true);
    await click('.nb-slots button:not(:disabled)');
    await waitFor('.nb-length button:not(:disabled)');
    await click('.nb-length button:not(:disabled)');
    await waitFor(review);
  }
  await choose();
  await text('2,175');
  assert.match(await evaluate('document.querySelector(".nb-summary").innerText'), /2,175/);
  if (![390,1440].includes(width)) return;
  state.mode='error';
  await click('[aria-label="Refresh availability"]');
  await text('Unable to load availability');
  state.mode='empty';
  await click('.nb-availability [role=alert]');
  await text('No available times');
  state.mode='conflict';
  await click('[aria-label="Refresh availability"]');
  await choose();
  const twice = () => evaluate('document.querySelector(".nb-dialog .nb-cta").click();document.querySelector(".nb-dialog .nb-cta")?.click()');
  await click(review);
  await waitFor('dialog[open]');
  await twice();
  await text('That time is no longer available');
  await choose();
  assert.equal(state.posts,1);
  state.mode='normal';
  await click(review);
  await waitFor('dialog[open]');
  await twice();
  await waitFor('[role=timer]');
  await text('3,350');
  await text('Continue to payment');
  const details = '/customer/bookings/' + state.hold.id;
  assert.equal(await evaluate('document.querySelector(".nb-dialog a[href$=payment]").pathname'), details + '/payment');
  const detailsLink = '.nb-dialog a[href="' + details + '"]';
  await waitFor(detailsLink);
  await wait(200);
  await capture('hold');
  assert.equal(state.posts,2);
  const start = await evaluate('performance.timeOrigin');
  await send('Page.reload',{ignoreCache:true});
  await until(async()=> (await evaluate('performance.timeOrigin').catch(()=>0))>start,'refresh');
  await waitFor('[role=timer]');
  await click(detailsLink);
  await waitFor('.bk-details');
  await evaluate('history.back()');
  await waitFor('[role=timer]');
  await text('This reservation has expired.');
  await click('.nb-dialog .nb-cta');
  await waitFor(review);
  assert.equal(state.posts,2);
  state.hold={...state.hold,is_organizer:false,hold_expires_at:new Date(Date.now()+60000).toISOString()};
  const previous = await evaluate('performance.timeOrigin');
  await send('Page.reload',{ignoreCache:true});
  await until(async()=> (await evaluate('performance.timeOrigin').catch(()=>0))>previous,'ownership check');
  await waitFor(review);
  assert.equal(await evaluate('!!document.querySelector("[role=timer]")'),false);
  await click('nav a[href="/customer/home"]');
  await waitFor('#plan .nb-cta');
  await until(()=>evaluate('document.querySelector("#plan .nb-cta").href.includes("length=60")'),'Planner loaded');
  await click('#plan .nb-cta');
  await waitFor('.nb-grid');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("start")'),'1080');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("length")'),'60');
  await click('nav a[href="/customer/bookings"]');
  await waitFor('.bk-list');
  await click('nav a[href="/customer/booking/new"]');
  await waitFor('.nb-grid');
  await evaluate('localStorage.clear();history.pushState({}, "", "/customer/booking/new?start=450");window.dispatchEvent(new PopStateEvent("popstate"))');
  await waitFor('#login-email');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("next")'),'/customer/booking/new?start=450');
  assert.equal(state.posts,2);
}
