const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Client } = require('pg');
const manifest = require('../database/checks/booking_rules_sha256.json');

function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replaceAll('\r\n', '\n');
}
const migrations = Object.entries({...manifest,...require("../database/checks/booking_enforcement_sha256.json")}).map(([file, hash]) => {
  const sql = read('migrations/' + file);
  assert.equal(crypto.createHash('sha256').update(sql).digest('hex'), hash, file);
  return sql;
});

const { base } = require('./fixtures/bookingTimeline');

test('disposable loopback cluster: customer availability benchmark', {
  skip: process.env.M02_LOCAL_PG !== '1', timeout: 600000
}, async t => {
  const bin = process.env.M02_PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-m02-'));
  const data = path.join(root, 'data');
  const password = crypto.randomUUID();
  const marker = 'm02_' + crypto.randomBytes(8).toString('hex');
  const port = crypto.randomInt(49152, 64000);
  const pw = path.join(root, 'pw');
  const run = (name, args) => execFileSync(path.join(bin, name), args, {
    windowsHide: true, stdio: 'ignore', timeout: 65000
  });
  let started = false;
  try {
    fs.writeFileSync(pw, password + '\n', { mode: 0o600 });
    run('initdb', ['--no-sync','-D',data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);
    fs.unlinkSync(pw);
    run('pg_ctl',['-D',data,'-l',path.join(root,'log'),'-o',
      '-h 127.0.0.1 -p ' + port + ' -c cluster_name=' + marker,'-w','start']);
    started = true;
    const connect = async database => {
      const c = new Client({database,host:'127.0.0.1',port,user:marker,password,ssl:false,connectionTimeoutMillis:4000});
      await c.connect();
      const {rows:[id]} = await c.query(`SELECT current_database() db, current_user AS actor,
        current_setting('cluster_name') marker, current_setting('data_directory') dir,
        host(inet_server_addr()) host, inet_server_port() port, current_setting('server_version') version`);
      assert.match(id.version, /^18\./);
      assert.equal(id.marker, marker);
      assert.equal(id.actor, marker);
      assert.equal(id.db, database);
      assert.equal(id.host, '127.0.0.1');
      assert.equal(id.port, port);
      assert.equal(path.resolve(id.dir), path.resolve(data));
      t.diagnostic([id.version,id.marker,id.host,id.port,id.db].join(' '));
      return c;
    };
    const a = await connect('postgres');
    const b = await connect('postgres');
    try {
      await a.query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
      await a.query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
      await a.query(`ALTER TABLE booking_passcodes DROP CONSTRAINT booking_passcodes_booking_id_fkey,
        ADD FOREIGN KEY(booking_id) REFERENCES bookings(id) ON DELETE CASCADE;
        INSERT INTO pods(name,status) VALUES ('fixture','AVAILABLE')`);
      for(const file of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
        '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline'])
        await a.query(read('migrations/'+file+'.sql'));
      const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
      const os = require('node:os');
      const service = require('../src/modules/booking/services/bookingService');
      const repo = require('../src/modules/booking/repositories/bookingRepository');
      const podId=(await a.query('SELECT id FROM pods LIMIT 1')).rows[0].id;
      const userId='10000000-0000-4000-8000-000000000001';
      await a.query(`INSERT INTO booking_durations(duration_minutes,display_label,sort_order)
        SELECT n,n||' minutes',n FROM generate_series(30,180,15) n WHERE n<>60`);
      const durations=(await a.query('SELECT id,duration_minutes FROM booking_durations ORDER BY duration_minutes')).rows;
      await a.query(`UPDATE operating_hours SET close_time='12:00';
        INSERT INTO operating_hours(weekday,open_time,close_time) SELECT n,'13:00','23:00' FROM generate_series(0,6) n;
        INSERT INTO cleaning_windows(weekday,start_time,end_time) SELECT n,'14:00','14:30' FROM generate_series(0,6) n;
        INSERT INTO booking_schedule_exceptions(exception_date,is_closed,open_time,close_time,reason)
          VALUES('2090-02-02',false,'07:00','17:00','Short day');
        INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at)
          SELECT '20000000-0000-4000-8000-000000000001',p.id,'SOLO',d,d+interval '60 minutes',1500,now()+interval '2 hours'
          FROM pods p,generate_series('2089-01-01 08:00+0530'::timestamptz,'2091-12-31 08:00+0530',interval '1 day') d`);
      const report={node:process.version,platform:os.version(),cpu:os.cpus()[0].model,logical:os.cpus().length,
        memory:os.totalmem(),pg:(await a.query('SHOW server_version')).rows[0].server_version,
        rows:(await a.query('SELECT count(*) FROM bookings')).rows[0].count,results:[]};
      const clients=[b];
      try {
        for(let i=1;i<4;i++) clients.push(await connect('postgres'));
        let queries=0;
        const repositories=clients.map(client=>{
          const counted={query(...args){queries++;return client.query(...args);},release(){}};
          const pool={connect:async()=>counted};
          return {...repo,getCustomerProfileId:id=>repo.getCustomerProfileId(id,counted),
            createBookingHold:data=>repo.createBookingHold(data,pool),
            getAvailabilitySnapshot:data=>repo.getAvailabilitySnapshot(data,pool)};
        });
        async function measure(mode,operation,step,work,n,warm) {
          const latency=[],errors=[];
          async function run(count,record) {
            for(let i=0;i<count;i+=4) await Promise.all(repositories.map(async(repository,j)=>{
              const start=performance.now();
              try {await work(i+j,repository,record);}
              catch(error){if(!record) throw error; errors.push(error.message);}
              if(record) latency.push(performance.now()-start);
            }));
          }
          await run(warm,false);
          const delay=monitorEventLoopDelay({resolution:10});
          delay.enable();
          queries=0;
          const start=performance.now();
          const rss=process.memoryUsage().rss;
          await run(n,true);
          const elapsed=performance.now()-start;
          delay.disable();
          latency.sort((x,y)=>x-y);
          const p=q=>+latency[Math.ceil(n*q)-1].toFixed(2);
          report.results.push({mode,operation,step,concurrency:4,n,warm,ms:+elapsed.toFixed(2),
            median:p(.5),p95:p(.95),p99:p(.99),queries,errors:errors.length,example:errors[0],
            loopP99ms:+(delay.percentile(99)/1e6).toFixed(2),rssBefore:rss,rssAfter:process.memoryUsage().rss});
          assert.equal(errors.length,0,errors[0]);
        }
        async function exercise(mode) {
          for(const [month,step,buffer] of [['01',10,10],['02',15,15],['03',30,20]]) {
            if(mode==='legacy') await a.query('UPDATE booking_settings SET availability_interval_minutes=$1,changeover_duration_minutes=$2',[step,buffer]);
            await measure(mode,'availability',step,async(i,repository)=>{
              const date='2090-'+month+(Math.floor(i/11)%2?'-02':'-01');
              const response=await service.getBookingAvailability({date,podId,durationId:durations[i%11].id},{repository});
              assert.equal(response.availabilityIntervalMinutes,step);
              assert.ok(response.slots.length);
            },44,12);
          }
          await measure(mode,'create',30,(i,repository,record)=>{
            const date=new Date(Date.UTC(2093,record?1:0,i+1)).toISOString().slice(0,10);
            return service.createBooking({userId,podId,bookingType:'SOLO',durationId:durations[i%11].id,
              startTime:date+'T15:00:00+05:30'},{repository});
          },24,4);
        }
        await exercise('legacy');
        await a.query("DELETE FROM booking_price_breakdowns WHERE booking_id IN (SELECT id FROM bookings WHERE start_time >= '2093-01-01'); DELETE FROM bookings WHERE start_time >= '2093-01-01'");
        for(const sql of migrations) await a.query(sql);
        const settings={...base.changes,availabilityIntervalMinutes:10,changeoverDurationMinutes:10,
          hours:Object.fromEntries(Array.from({length:7},(_,i)=>[i,[['06:00','12:00'],['13:00','23:00']]])),
          cleaning:Object.fromEntries(Array.from({length:7},(_,weekday)=>[crypto.randomUUID(),{active:true,weekday,period:['14:00','14:30']}])),
          durations:Object.fromEntries(durations.map(d=>[d.id,{minutes:d.duration_minutes,order:d.duration_minutes,active:true}])),
          exceptions:{'2090-02-02':{period:['07:00','17:00'],reason:'Short day'}}};
        await a.query(`UPDATE bookings SET occupied_until=end_time+CASE WHEN extract(day FROM start_time)::int%2=0
          THEN interval '10 minutes' ELSE interval '20 minutes' END,paid_cancellation_window_minutes_snapshot=60;
          ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled`);
        await a.query(`INSERT INTO booking_configuration_revisions(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
          VALUES(gen_random_uuid(),1,'BASELINE','2025-01-01 UTC','2025-01-01 UTC',$1,NULL,NULL),
          (gen_random_uuid(),2,'PUBLISH','2025-01-02 UTC','2090-02-01 00:00+0530','{"availabilityIntervalMinutes":15,"changeoverDurationMinutes":15}',$2,'fixture'),
          (gen_random_uuid(),3,'PUBLISH','2025-01-03 UTC','2090-03-01 00:00+0530','{"availabilityIntervalMinutes":30,"changeoverDurationMinutes":20}',$2,'fixture')`,[settings,userId]);
        await a.query(`ALTER TABLE booking_configuration_revisions ENABLE TRIGGER booking_publication_disabled;
          UPDATE booking_settings SET configuration_version=3;
          CREATE ROLE fitpod_booking_v4 LOGIN;
          GRANT SELECT ON bookings,pods,booking_settings,booking_configuration_revisions,booking_pricing_rules,customer_profiles,booking_participants TO fitpod_booking_v4;
          GRANT SELECT(booking_id,created_at) ON booking_passcodes TO fitpod_booking_v4;
          GRANT UPDATE(id) ON booking_settings,pods TO fitpod_booking_v4;
          GRANT UPDATE(status,payment_status,hold_expires_at,updated_at) ON bookings TO fitpod_booking_v4;
          GRANT UPDATE(status) ON booking_participants TO fitpod_booking_v4;
          GRANT INSERT ON booking_price_breakdowns TO fitpod_booking_v4;
          GRANT EXECUTE ON FUNCTION public.issue_booking TO fitpod_booking_v4;
          CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'`);
        for(const client of clients) await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
        await exercise('versioned');
        fs.writeFileSync(path.join(__dirname,'../docs/booking-rules-phase-06-benchmark.json'),JSON.stringify(report,null,2)+'\n');
      } finally { await Promise.all(clients.slice(1).map(client=>client.end())); }
    } finally { await Promise.all([a.end(),b.end()]); }
  } finally {
    if (started || fs.existsSync(path.join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    if (!fs.existsSync(path.join(data,'postmaster.pid'))) fs.rmSync(root,{recursive:true,force:true});
    assert.equal(fs.existsSync(root),false);
  }
});
