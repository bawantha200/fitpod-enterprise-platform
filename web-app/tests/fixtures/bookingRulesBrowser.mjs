import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export async function mountRulesFixture(app,require,cleanup) {
  const {startFixtureDatabase}=require('./tests/fixtures/staffSessionPostgres');
  const {base}=require('./tests/fixtures/bookingTimeline');
  const {createAdminBookingRulesRouter}=require('./src/modules/booking/routes/adminBookingRulesRoutes');
  const requireAdminAuth=require('./src/modules/staff/middleware/requireAdminAuth.js');
  const sql=async path=>(await readFile(new URL('../../../backend/'+path,import.meta.url),'utf8')).replaceAll('\r\n','\n');
  const pool=await startFixtureDatabase({after:fn=>cleanup.push(fn)}, {async initialize(db){
    await db.query(await sql('tests/fixtures/bookingBaseline.v1.schema.sql'));
    await db.query(await sql('tests/fixtures/bookingBaseline.v1.seed.sql'));
  }});
  const calls=[];
  let offline=false;
  app.use('/api/admin/booking-rules',(req,res,next)=>{
    calls.push([req.method,req.path]);
    if(offline) return req.socket.destroy();
    next();
  },createAdminBookingRulesRouter({requireAdminAuth,pool}));
  const out=new URL('../../artifacts/booking-rules/',import.meta.url);
  await mkdir(out,{recursive:true});
  const install=async()=>{
    for (const name of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
      '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline']) {
      await pool.query(await sql('migrations/'+name+'.sql'));
    }
    for(const manifest of ['booking_rules','booking_enforcement']) {
      for(const [file,hash] of Object.entries(require('./database/checks/'+manifest+'_sha256.json'))){
        const source=await sql('migrations/'+file);
        assert.equal(createHash('sha256').update(source).digest('hex'),hash);
        await pool.query(source);
      }
    }
    const config=structuredClone(base.changes);
    config.cleaning[randomUUID()]={active:true,weekday:1,period:['12:00','13:00']};
    config.durations[randomUUID()]={active:false,minutes:90,order:2};
    config.exceptions['2091-04-14']={period:null,reason:'Holiday closure'};
    config.exceptions['2025-02-01']={period:['08:00','16:00'],reason:'Special opening hours'};
    await pool.query("INSERT INTO pods(name,status) VALUES ('Fixture','AVAILABLE')");
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled');
      await client.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes)
        VALUES(gen_random_uuid(),1,'BASELINE','2025-01-01 UTC','2025-01-01 UTC',$1)`,[config]);
      for(let i=2;i<=10;i++){
        await client.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
          VALUES(gen_random_uuid(),$1,'PUBLISH',$2,$3,$4,'10000000-0000-4000-8000-000000000001','Fixture Operator')`,
          [i,'2025-01-'+String(i).padStart(2,'0')+' UTC',i<9?'2025-01-0'+i+' UTC':'2091-05-0'+(i-8)+' 00:00+0530',
            i<9?{soloHoldMinutes:i%2?6:5}:i===9?{availabilityIntervalMinutes:30}:{changeoverDurationMinutes:20}]);
      }
      await client.query('UPDATE booking_settings SET configuration_version=10');
      await client.query('ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled');
      await client.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,status,payment_status)
        SELECT '20000000-0000-4000-8000-000000000001',id,'SOLO','2091-01-01 08:00+0530',
          '2091-01-01 09:00+0530',100,'PENDING','PENDING' FROM pods;
        UPDATE bookings SET hold_expires_at=now()+interval '1 hour',occupied_until=end_time+interval '15 minutes',
          paid_cancellation_window_minutes_snapshot=60`);
      await client.query('COMMIT');
    }finally{client.release();}
  };
  return async({evaluate,clickText,waitForText,assertWidths,waitFor,send})=>{
    const screenshot=async name=>{
      await assertWidths();
      await evaluate('document.querySelector(\'a[href="/admin/booking-rules"]\')?.scrollIntoView({block:"center"});window.scrollTo(0,0)');
      await delay(150);
      const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      await writeFile(new URL(name+'.png',out),Buffer.from(data,'base64'));
    };
    const change=async (selector,value)=>evaluate(`(()=>{
      const input=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
    })()`);
    const check=async()=>{
      const anonymous=await send('Runtime.evaluate',{expression:
        "fetch('/api/admin/booking-rules/history',{credentials:'omit'}).then(response=>response.status)",
        awaitPromise:true,returnByValue:true});
      assert.equal(anonymous.result.value,401);
      await evaluate('document.querySelector(\'a[href="/admin/booking-rules"]\').click()');
      await waitForText('Gym booking settings are unavailable');
      await screenshot('not-ready');
      await install();
      await clickText('Refresh');
      await waitForText('Solo reservation hold');
      await screenshot('general');
      for(const width of [390,768]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
        await delay(150);
        const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
        await writeFile(new URL('general-'+width+'.png',out),Buffer.from(data,'base64'));
      }
      await assertWidths();
      assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".editor select option:disabled")).map(o=>o.value)'),['5','3']);
      assert.equal(await evaluate('document.querySelector(".gym-rules .review button:last-child").disabled'),true);
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
      assert.ok(await evaluate('document.activeElement.matches(":focus-visible")'));
      await change('.editor select','30');
      await waitForText('Choose a future workout date');
      await evaluate('document.querySelector(\'a[href="/admin/pricing"]\').click()');
      await waitForText('Discard unsaved changes?');
      await clickText('Keep editing');
      await clickText('Configuration History');
      await waitForText('Discard unsaved changes?');
      await clickText('Keep editing');
      await change('.editor aside input','2091-01-01');
      await clickText('Operating Hours');
      await waitForText('Close day');
      await clickText('Add period');
      await waitForText('End after opening');
      await evaluate('document.querySelectorAll(".gym-rules fieldset.line")[0].querySelectorAll("button[aria-label]")[1].click()');
      const day=new Date('2091-01-01').getUTCDay();
      await evaluate(`Array.from(document.querySelectorAll(".gym-rules fieldset.line"))[${day}].querySelector(".row:last-child button:last-child").click()`);
      await clickText('Preview impact');
      await waitForText('Earliest safe date');
      await waitForText('2091-01-02');
      assert.equal(await evaluate('document.querySelector(".editor aside input").value'),'2091-01-01');
      await screenshot('conflict');
      await clickText('Discard changes');
      await clickText('Discard draft');
      await waitForText('No changes yet.');
      for(const [label,text,file] of [['Booking Durations','New duration','durations'],['Operating Hours','Copy a daily schedule','hours'],
        ['Cleaning Management','Recurring windows','cleaning'],['Schedule Exceptions','Exception date','exceptions'],
        ['Scheduled Changes','View details','scheduled']]){
        await clickText(label);await waitForText(text);await screenshot(file);
        if(file==='cleaning') assert.equal(await evaluate('document.querySelector(".editor select option:disabled")?.value'),'0');
      }
      await clickText('View details');await waitForText('Preview cancellation');
      await clickText('Preview cancellation');await waitForText('Advisory preview only.');
      await clickText('Edit local replacement');await waitForText('Review replacement');
      await change('.editor select','10');await clickText('Preview impact');await waitForText('Advisory preview only.');
      await clickText('Discard changes');await clickText('Discard draft');await waitForText('View details');
      await clickText('Configuration History');await waitForText('Page 1 of 2');await screenshot('history');
      await clickText('Next');await waitForText('Page 2 of 2');
      await clickText('View details');await waitForText('Change details');await clickText('Close');
      await clickText('Current Settings');await waitForText('Solo reservation hold');
      await waitFor(()=>evaluate('!!document.querySelector(".editor .form-grid:nth-of-type(3) select")'),'Missing policy editor');
      await change('.editor .form-grid:nth-of-type(3) select','7');
      await pool.query(`ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled;
        INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
          VALUES(gen_random_uuid(),11,'PUBLISH',now(),now(),'{"soloHoldMinutes":8}','10000000-0000-4000-8000-000000000001','Fixture Operator');
        UPDATE booking_settings SET configuration_version=11;
        ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled`);
      await clickText('Preview impact');await waitForText('configuration changed');
      await clickText('Discard changes');await clickText('Discard draft');await waitForText('No changes yet.');
      offline=true;await clickText('Refresh');await waitForText('Check your connection');offline=false;
      assert.ok(calls.every(([method,path])=>method==='GET'||(method==='POST'&&path==='/preview')));
      assert.equal((await pool.query('SELECT count(*) FROM booking_configuration_revisions')).rows[0].count,'11');
      await evaluate('document.querySelector(\'a[href="/admin/bookings"]\').click()');
      await waitFor(()=>evaluate('location.pathname==="/admin/bookings"'),'Did not return to bookings');
      console.log('Booking rules browser checks passed',calls.length);
    };
    try{await check();}catch(error){
      console.error('Rules browser failure',await evaluate('document.querySelector(".gym-rules")?.innerText.slice(-600)'),calls.slice(-4));
      throw error;
    }
  };
}
