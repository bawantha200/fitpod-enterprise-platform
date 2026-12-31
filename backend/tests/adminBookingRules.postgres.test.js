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
const { admin,signingKey,command,request } = require('./fixtures/adminRulesHttp');
const { once } = require('node:events');
const policy = require('../src/modules/booking/config/bookingRulesPolicy');

test('disposable loopback cluster: Admin rules HTTP qualification', {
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
    const client = await connect('postgres');
    const servers = [];
    const table = 'public.booking_configuration_revisions';
    const pool = {connect:async()=>({query:client.query.bind(client),release() {}})};
    const { requireAdminAuth } = require('../src/modules/staff/index');
    const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
    const staff = createStaffIdentityRepository(client.query.bind(client));
    const serve = async router => {
      const app = require('express')();
      app.locals.staffAuthorization = {signingKey,identityRepository:staff,revocationRepository:staff};
      app.use('/api/admin/booking-rules',router.createAdminBookingRulesRouter({pool,requireAdminAuth}));
      const server = app.listen(0,'127.0.0.1');
      servers.push(server);
      await once(server,'listening');
      return request(server);
    };
    try {
      await client.query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
      await client.query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
      // The booking fixture contains customers only. Add a local staff identity and role.
      await client.query(`ALTER TABLE users DROP CONSTRAINT users_user_type_check;
        CREATE TABLE roles(id integer PRIMARY KEY,name text);
        INSERT INTO roles VALUES(1,'ADMIN');
        CREATE TABLE staff_profiles(user_id uuid, role_id integer);
        CREATE TABLE group_booking_workflows(booking_id uuid PRIMARY KEY, single_deadline boolean,
          invitation_expires_at timestamptz, confirmation_expires_at timestamptz);
        INSERT INTO pods(name,status) VALUES('fixture','AVAILABLE')`);
      await client.query("INSERT INTO users(id,name,email,password_hash,user_type,account_status) VALUES($1,'Fixture Admin','admin@fixture.test','!','STAFF','ACTIVE')",[admin]);
      await client.query('INSERT INTO staff_profiles VALUES($1,1)',[admin]);
      const call = await serve(require('../src/modules/booking/routes/adminBookingRulesRoutes'));
      const draft = command();
      const preview = {...draft,type:'PUBLISH'};
      const unavailable = async () => {
        assert.equal((await call('/',503)).code,'CONFIGURATION_NOT_READY');
        assert.equal((await call('/preview',503,preview)).code,'CONFIGURATION_NOT_READY');
        assert.equal((await call('/publish',503,draft)).code,'PUBLICATION_DISABLED');
      };
      await unavailable();
      for (const sql of migrations) await client.query(sql);
      await unavailable();
      const insert = `INSERT INTO ${table}(id,change_id,revision_number,event_type,recorded_at,activates_at,changes)
        VALUES ($1,$2,1,'BASELINE',$3,$3,$4)`;
      const params = [base.id,base.change,base.recorded,base.changes];
      await assert.rejects(client.query(insert,params),{code:'42501'});
      await client.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
      await client.query(insert,params);
      await client.query('ALTER TABLE '+table+' ENABLE TRIGGER booking_publication_disabled');
      const current = await call('/',200);
      assert.equal(current.revision,'1');
      assert.equal(current.publicationEnabled,false);
      assert.equal(current.configuration.soloHoldMinutes,5);
      assert.deepEqual(current.options.availabilityIntervalMinutes.qualified,[10,15,30]);
      assert.ok(!current.options.soloHoldMinutes.qualified.includes(3));
      assert.ok(!current.options.changeoverDurationMinutes.qualified.includes(0));
      assert.equal((await call('/durations',200)).minimumMinutes,60);
      assert.equal((await call('/exceptions',200)).total,0);
      await call('/history?limit=51',400);
      await call('/scheduled?bad=1',400);
      await call('/scheduled/not-a-uuid',400);
      await call('/history/'+crypto.randomUUID(),404);
      await call('/effective?date=2000-01-01',400);
      assert.equal((await call('/preview',200,preview)).conflictCount,0);
      assert.equal((await call('/preview',409,{...preview,expectedVersion:'2'})).code,'STALE_REVISION');
      await call('/preview',400,{...preview,effectiveDate:current.localDate});
      await call('/preview',422,{...preview,changes:{soloHoldMinutes:3}});
      const date = '2090-01-10';
      const weekday = new Date(date).getUTCDay();
      const schedule = {...draft,effectiveDate:date,changes:{hours:{[weekday]:[['04:00','20:00']]}}};
      await call('/preview',400,{...preview,effectiveDate:date,changes:{hours:{1:[['21:00','19:00']]}}});
      await client.query(`INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,
        hold_expires_at) SELECT customer_profiles.id,pods.id,'SOLO','2090-01-10 20:00+05:30',
        '2090-01-10 21:00+05:30',2000,now()+interval '15 minutes' FROM customer_profiles CROSS JOIN pods LIMIT 1`);
      assert.equal((await call('/preview',200,{...schedule,type:'PUBLISH'})).unresolvedCommitments,true);
      await client.query("UPDATE bookings SET occupied_until=end_time+interval '15 minutes',paid_cancellation_window_minutes_snapshot=60");
      const evidence = async()=> (await client.query(`SELECT
        (SELECT jsonb_agg(b) FROM bookings b) bookings,
        (SELECT jsonb_agg(r) FROM ${table} r) revisions,
        (SELECT jsonb_agg(s) FROM booking_settings s) settings,
        (SELECT count(*) FROM payments) payments`)).rows[0];
      const before = await evidence();
      const conflict = await call('/preview',200,{...schedule,type:'PUBLISH'});
      assert.equal(conflict.conflictCount,1);
      assert.equal(conflict.earliestSafeDate,'2090-01-11');
      assert.deepEqual(Object.keys(conflict.conflicts[0]).sort(),['code','count','date']);
      const holiday = await call('/preview',200,{...preview,effectiveDate:date,
        changes:{exceptions:{[date]:{period:null,reason:'holiday'}}}});
      assert.equal(holiday.earliestSafeDate,null);
      assert.equal(holiday.conflictCount,1);
      assert.deepEqual(await evidence(),before);

      // Load a private test-only dependency graph after verifying this new cluster.
      // No application module, endpoint or environment setting controls this double.
      const isolated = (relative,dependencies) => {
        const file = require.resolve('../src/modules/booking/'+relative);
        const load = require('node:module').createRequire(file);
        const fixture = {};
        require('node:vm').compileFunction(fs.readFileSync(file,'utf8'),['module','require'])(
          fixture, name => dependencies[name] ?? load(name));
        return fixture.exports;
      };
      const double = {'../config/bookingRulesPolicy':{...policy,publicationEnabled:true}};
      const publication = isolated('services/bookingConfigurationPublication',double);
      const service = isolated('services/adminBookingRulesService',{...double,'./bookingConfigurationPublication':publication});
      const controller = isolated('controllers/adminBookingRulesController',{'../services/adminBookingRulesService':service});
      const write = await serve(isolated('routes/adminBookingRulesRoutes',{'../controllers/adminBookingRulesController':controller}));
      await client.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
      try {
        assert.equal((await write('/publish',409,schedule)).code,'BOOKING_CONFLICT');
        const future = {...schedule,changes:{changeoverDurationMinutes:20}};
        assert.equal((await write('/publish',200,future)).version,'2');
        assert.equal((await write('/publish',200,future)).replay,true);
        await write('/publish',409,{...future,id:crypto.randomUUID()});
        assert.equal((await call('/effective?date='+date,200)).configuration.changeoverDurationMinutes,20);
        const route = '/scheduled/'+draft.change;
        assert.equal((await call('/scheduled',200)).total,1);
        assert.equal((await call(route,200)).admin,'Fixture Admin');
        const replacement = {id:crypto.randomUUID(),previous:draft.id,expectedVersion:'2',
          effectiveDate:date,changes:{changeoverDurationMinutes:25}};
        await call('/preview',200,{...replacement,type:'REPLACE',change:draft.change});
        assert.equal((await write(route,200,replacement)).version,'3');
        const cancel = {id:crypto.randomUUID(),previous:replacement.id,expectedVersion:'3'};
        await call('/preview',200,{...cancel,type:'CANCEL',change:draft.change});
        assert.equal((await write(route+'/cancel',200,cancel)).version,'4');
        await call(route,404);
        assert.equal((await call('/scheduled',200)).total,0);
        const history = await call('/history?page=2&limit=1',200);
        assert.equal(history.total,4);
        assert.equal(history.items[0].id,replacement.id);
        assert.equal((await call('/history/'+draft.id,200)).status,'SUPERSEDED');
        assert.equal((await call('/effective?date='+date,200)).configuration.changeoverDurationMinutes,15);
        const actors = await client.query('SELECT DISTINCT created_by FROM '+table+' WHERE revision_number>1');
        assert.deepEqual(actors.rows,[{created_by:admin}]);
        assert.deepEqual((await evidence()).bookings,before.bookings);
        await call('/publish',503,draft);
      } finally { await client.query('ALTER TABLE '+table+' ENABLE TRIGGER booking_publication_disabled'); }
      await assert.rejects(client.query(insert,params),{code:'42501'});
      assert.equal(policy.publicationEnabled,false);
    } finally {
      await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));
      await client.end();
    }
  } finally {
    if (started || fs.existsSync(path.join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    if (!fs.existsSync(path.join(data,'postmaster.pid'))) fs.rmSync(root,{recursive:true,force:true});
    assert.equal(fs.existsSync(root),false);
  }
});
