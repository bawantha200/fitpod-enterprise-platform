import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(new URL('../../../backend/package.json',import.meta.url));
const mobile = require('../customer-mobile/tests/helpers/renderBookingOptions');
const {startFixtureDatabase}=require('./tests/fixtures/staffSessionPostgres');
const {base}=require('./tests/fixtures/bookingTimeline');
const service=require('./src/modules/booking/services/bookingService');
const repo=require('./src/modules/booking/repositories/bookingRepository');
const read=async file=>(await readFile(new URL('../../../backend/'+file,import.meta.url),'utf8')).replaceAll('\r\n','\n');

export async function datedFixture({after,origin,send,evaluate,until,directory,install}) {
  const db=await startFixtureDatabase({after},{async initialize(pool) {
    await pool.query(await read('tests/fixtures/bookingBaseline.v1.schema.sql'));
    await pool.query(await read('tests/fixtures/bookingBaseline.v1.seed.sql'));
  }});
  const pods=(await db.query("INSERT INTO pods(name,status) VALUES('Colombo Studio','AVAILABLE') RETURNING id,name,status,capacity")).rows;
  const date='2090-03-01';
  let activated=false;
  const runtime={async connect(){
    const client=await db.connect();
    try {
      if(activated) await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
      return {query:client.query.bind(client), release:()=>client.release(activated)};
    } catch(error) {client.release(true);throw error;}
  }};
  const repository={
    getDatedDurations:d=>repo.getDatedDurations(d,runtime,true),
    getAvailabilitySnapshot:params=>repo.getAvailabilitySnapshot(params,runtime)
  };
  install(async(req,res,path)=>{
    res.setHeader('Content-Type','application/json');
    res.setHeader('Cache-Control','no-store');
    const query=Object.fromEntries(new URL(req.url,origin).searchParams);
    try {
      if(req.method!=='GET') throw Error('Read fixture');
      if(path==='/api/bookings/durations') return res.end(JSON.stringify({success:true,...await service.getCustomerOptions({date:query.date,repository})}));
      const data=path==='/api/pods'?pods:path==='/api/bookings/my'?{bookings:[]}:
        path==='/api/bookings/availability'?await service.getBookingAvailability(query,{repository}):null;
      res.end(JSON.stringify({success:true,data}));
    } catch(error) {
      console.log(path,error.message);
      res.statusCode=error.statusCode || 503;
      res.end(JSON.stringify({success:false,message:error.message}));
    }
  });
  async function check(state,length) {
    const url=origin+'/customer/booking/new?date='+date+'&start=1080&length='+(length||45)+'&stage='+state;
    const start=performance.now();
    await send('Page.navigate',{url});
    const selector=length?'.nb-length button[aria-pressed=true]':'.nb-grid .nb-cta:disabled';
    const expected=length?length+' min':length===0?'Choose a valid session':'Unable to load pods';
    await until(()=>evaluate(`location.href.includes('stage=${state}') && document.body?.innerText.includes('${expected}') && !!document.querySelector('${selector}')`).catch(()=>false),state).catch(async error=>{
      console.log(await evaluate('[location.search,document.body.innerText.slice(-550)]'));
      throw error;
    });
    console.log(state,'Chrome navigation to evidence (ms)',Math.round(performance.now()-start));
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
    const height=await evaluate('document.documentElement.scrollHeight');
    const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:88,captureBeyondViewport:true,
      clip:{x:0,y:0,width:await evaluate('innerWidth'),height,scale:1}});
    await writeFile(join(directory,state+'.jpg'),Buffer.from(shot.data,'base64'));
    await mobile(origin,date,length);
  }
  await check('legacy',60);
  for(const name of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
    '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline']) await db.query(await read('migrations/'+name+'.sql'));
  for(const manifest of ['booking_rules','booking_enforcement']) {
    for(const [file,hash] of Object.entries(require('./database/checks/'+manifest+'_sha256.json'))) {
      const sql=await read('migrations/'+file);
      assert.equal(createHash('sha256').update(sql).digest('hex'),hash);
      await db.query(sql);
    }
  }
  await check('additive',60);
  const old=Object.keys(base.changes.durations)[0];
  const change={durations:{[old]:{active:false},[randomUUID()]:{minutes:45,order:2,active:true}},availabilityIntervalMinutes:30};
  async function insert(sql,params) {
    const client=await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled');
      await client.query(sql,params);
      await client.query('ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled');
      await client.query('UPDATE booking_settings SET configuration_version=(SELECT max(revision_number) FROM booking_configuration_revisions)');
      await client.query('COMMIT');
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }
  const head='INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name) VALUES ';
  await insert(head+`(gen_random_uuid(),1,'BASELINE','2025-01-01 UTC','2025-01-01 UTC',$1,NULL,NULL),
    (gen_random_uuid(),2,'PUBLISH','2025-01-02 UTC','2090-03-01 00:00+0530',$2,'10000000-0000-4000-8000-000000000001','Fixture')`,[base.changes,change]);
  await check('transition',60);
  await db.query(`CREATE ROLE fitpod_booking_v4 LOGIN;
    GRANT SELECT ON bookings,pods,booking_settings,booking_configuration_revisions,booking_pricing_rules TO fitpod_booking_v4;
    GRANT SELECT(booking_id,created_at) ON booking_passcodes TO fitpod_booking_v4;
    GRANT UPDATE(id) ON booking_settings TO fitpod_booking_v4;
    CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'`);
  activated=true;
  await check('scheduled',45);
  await insert(head+`(gen_random_uuid(),3,'PUBLISH','2025-01-03 UTC','2025-01-03 UTC',$1,'10000000-0000-4000-8000-000000000001','Fixture')`,[{maxAdvanceBookingDays:0}]);
  await evaluate('document.querySelector(".nb-availability h2 button").click()');
  await until(()=>evaluate('!location.search.includes("start=") && !!document.querySelector(".nb-grid .nb-cta:disabled")'),'stale cleared');
  await check('today-only',0);
  await db.query('UPDATE booking_settings SET configuration_version=4');
  await check('invalid',null);
}
