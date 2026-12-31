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
const migrations = Object.entries(manifest).map(([file, hash]) => {
  const sql = read('migrations/' + file);
  assert.equal(crypto.createHash('sha256').update(sql).digest('hex'), hash, file);
  return sql;
});

const { base } = require('./fixtures/bookingTimeline');
const { coordinated } = require('../src/modules/booking/repositories/bookingConfigurationRepository');
const production = require('../src/modules/booking/services/bookingConfigurationPublication');
const policy = require('../src/modules/booking/config/bookingRulesPolicy');

test('disposable loopback cluster: timeline publication and reservation coordination', {
  skip: process.env.M02_LOCAL_PG !== '1', timeout: 120000
}, async t => {
  const bin = process.env.M02_PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-m02-'));
  const data = path.join(root, 'data');
  const password = crypto.randomUUID();
  const marker = 'm02_' + crypto.randomBytes(8).toString('hex');
  const port = crypto.randomInt(49152, 64000);
  const pw = path.join(root, 'pw');
  const run = (name, args) => execFileSync(path.join(bin, name), args, {
    windowsHide: true, stdio: 'ignore', timeout: 30000
  });
  let started = false;
  try {
    fs.writeFileSync(pw, password + '\n', { mode: 0o600 });
    run('initdb', ['-D',data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);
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
    const table = 'public.booking_configuration_revisions';
    try {
      await a.query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
      await a.query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
      await a.query(`CREATE TABLE group_booking_workflows(booking_id uuid PRIMARY KEY, single_deadline boolean,
          invitation_expires_at timestamptz, confirmation_expires_at timestamptz, round_number integer);
        INSERT INTO pods(name,status) VALUES ('fixture','AVAILABLE')`);
      for (const sql of migrations) await a.query(sql);
      const insert = `INSERT INTO ${table}(id,change_id,revision_number,event_type,recorded_at,activates_at,changes)
        VALUES ($1,$2,1,'BASELINE',$3,$3,$4)`;
      const params = [base.id,base.change,base.recorded,base.changes];
      await assert.rejects(a.query(insert,params),{code:'42501'});
      await assert.rejects(production.publish(a,{},{}),/PUBLICATION_DISABLED/);
      // Only these two verified sessions in this freshly initialized cluster.
      // Compile an isolated test copy without changing require.cache or production exports.
      const file = require.resolve('../src/modules/booking/services/bookingConfigurationPublication');
      const localRequire = require('node:module').createRequire(file);
      const fixture = {};
      require('node:vm').compileFunction(fs.readFileSync(file,'utf8'),['module','require'])(
        fixture, name => name === '../config/bookingRulesPolicy' ? {...policy,publicationEnabled:true} : localRequire(name));
      const actor = { role:'ADMIN', userId:'10000000-0000-4000-8000-000000000001',displayName:'Synthetic actor' };
      const send = (command, second=false) => fixture.exports.publish(second ? b : a,command,actor);
      const command = (v,changes,extra={}) => ({ id:crypto.randomUUID(), change:crypto.randomUUID(),
        type:'PUBLISH',expectedVersion:String(v),changes,...extra });
      const version = async () => (await a.query('SELECT configuration_version FROM booking_settings')).rows[0].configuration_version;
      await a.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
      await a.query(insert,params);
      const first = command(1,{soloHoldMinutes:6});
      const second = command(1,{soloHoldMinutes:7});
      const results = await Promise.allSettled([send(first),send(second,true)]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1,JSON.stringify(results));
      assert.equal(results.find(r=>r.status==='rejected').reason.code,'STALE_REVISION');
      const winner = results[0].status==='fulfilled' ? first : second;
      assert.equal((await send(winner)).replay,true);
      await assert.rejects(send({...winner,changes:{soloHoldMinutes:8}}),/RETRY_MISMATCH/);
      assert.equal(await version(),'2');

      // Force failure after INSERT and verify both stores roll back.
      await a.query('ALTER TABLE booking_settings ADD CONSTRAINT stop_test CHECK(configuration_version < 3)');
      await assert.rejects(send(command(2,{soloHoldMinutes:8})),{code:'23514'});
      assert.equal(await version(),'2');
      assert.equal((await a.query('SELECT count(*) FROM '+table)).rows[0].count,'2');
      await a.query('ALTER TABLE booking_settings DROP CONSTRAINT stop_test');
      const date = '2090-01-10';
      const holiday = command(2,{exceptions:{[date]:{period:null,reason:'holiday'}}},{effectiveDate:date});
      assert.deepEqual((await production.preview(a,holiday)).issues,[]);
      const waitForLock = async (observer, waiter, blocker=observer) => {
        for (let i=0;i<100;i++) {
          const lock = await observer.query('SELECT $2::int=ANY(pg_blocking_pids($1)) AS waiting',[waiter.processID,blocker.processID]);
          if (lock.rows[0].waiting) return;
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        assert.fail('Expected coordination lock wait');
      };
      let blocked;
      await coordinated(a,false,async ({decision}) => {
        assert.equal(decision.version,'2');
        blocked = send(holiday,true).catch(e=>e);
        await waitForLock(a,b);
        await a.query(`SELECT id FROM pods ORDER BY id FOR UPDATE`);
        await a.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,
          status,payment_status,occupied_until,paid_cancellation_window_minutes_snapshot)
          SELECT customer_profiles.id,pods.id,'SOLO','2090-01-10 10:00+05:30','2090-01-10 11:00+05:30',2000,
          'CONFIRMED','COMPLETED','2090-01-10 11:15+05:30',60 FROM customer_profiles CROSS JOIN pods LIMIT 1`);
      });
      const conflict = await blocked;
      assert.equal(conflict.code,'BOOKING_CONFLICT');
      assert.equal(conflict.report.issues[0].code,'UNRESOLVED_COMMITMENT');
      assert.equal(conflict.report.earliestSafeDate,null);
      assert.equal(await version(),'2');
      await a.query(`INSERT INTO booking_passcodes(booking_id,passcode_hash,status,valid_from,valid_until)
        SELECT id,'synthetic','ACTIVE',start_time,end_time FROM bookings`);
      await assert.rejects(send(holiday), error => error.report.issues[0].code === 'PROTECTED_OCCUPANCY');
      await a.query(`INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
        SELECT customer_id,id,'BOOKING',total_amount,'PAYHERE','synthetic','PENDING' FROM bookings`);
      assert.equal((await production.preview(a,holiday)).issues[0].code,'PAYMENT_VERIFICATION');
      await a.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,
          occupied_until,hold_expires_at,paid_cancellation_window_minutes_snapshot)
        SELECT customer_id,pod_id,'SHARED',start_time+interval '2 hours',end_time+interval '2 hours',
          total_amount,end_time+interval '2 hours',now()+interval '5 minutes',60 FROM bookings;
        INSERT INTO group_booking_workflows
          SELECT id,true,hold_expires_at,hold_expires_at,2 FROM bookings WHERE booking_type='SHARED'`);
      assert.equal((await production.preview(a,holiday)).issues.length,2);
      const originalRows = (await a.query('SELECT * FROM bookings ORDER BY id')).rows;
      const cleaning = command(2,{cleaning:{[crypto.randomUUID()]:{
        active:true,weekday:new Date(date).getUTCDay(),period:['11:10','11:30']}}},{effectiveDate:date});
      assert.equal((await production.preview(a,cleaning)).earliestSafeDate,'2090-01-11');
      const future = command(2,{changeoverDurationMinutes:30},{effectiveDate:date});
      await send(future);
      const replaced = command(3,{changeoverDurationMinutes:25},{type:'REPLACE',
        effectiveDate:date,previous:future.id,change:future.change});
      await send(replaced);
      await send(command(4,{},{type:'CANCEL',previous:replaced.id,change:future.change}));
      await coordinated(a,false,async ({plan}) => assert.equal(plan.resolve(date).changeoverDurationMinutes,15));

      // Hold publisher at settings UPDATE after it has taken the exclusive lock.
      await a.query(`CREATE FUNCTION fixture_wait() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(90); RETURN NEW; END $$;
        CREATE TRIGGER fixture_wait BEFORE UPDATE ON booking_settings FOR EACH ROW EXECUTE FUNCTION fixture_wait()`);
      const observer = await connect('postgres');
      try {
        await observer.query('SELECT pg_advisory_lock(90)');
        const publication = send(command(5,{soloHoldMinutes:9}));
        await waitForLock(observer,a);
        const reader = coordinated(b,false,async ({decision,plan}) => [decision.version,plan.resolve(date).soloHoldMinutes]);
        await waitForLock(observer,b,a);
        await observer.query('SELECT pg_advisory_unlock(90)');
        await publication;
        assert.deepEqual(await reader,['6',9]);
      } finally { await observer.end(); }
      await a.query('ALTER TABLE '+table+' ENABLE TRIGGER booking_publication_disabled');
      assert.deepEqual((await a.query('SELECT * FROM bookings ORDER BY id')).rows,originalRows);
      await assert.rejects(a.query(insert,params),{code:'42501'});
      assert.equal(policy.publicationEnabled,false);
      await assert.rejects(production.publish(a,first,actor),/PUBLICATION_DISABLED/);
    } finally { await Promise.all([a.end(),b.end()]); }
  } finally {
    if (started || fs.existsSync(path.join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    if (!fs.existsSync(path.join(data,'postmaster.pid'))) fs.rmSync(root,{recursive:true,force:true});
    assert.equal(fs.existsSync(root),false);
  }
});
