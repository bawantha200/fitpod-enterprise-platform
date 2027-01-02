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
const { coordinated } = require('../src/modules/booking/repositories/bookingConfigurationRepository');
const production = require('../src/modules/booking/services/bookingConfigurationPublication');
const policy = require('../src/modules/booking/config/bookingRulesPolicy');

test('disposable loopback cluster: booking enforcement', {
  skip: process.env.M02_LOCAL_PG !== '1',
  timeout: process.env.FITPOD_BOOKING_CONNECTED_TEST === '1' ? 360000 : 180000
}, async t => {
  const bin = process.env.M02_PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fitpod-m02-'));
  const data = path.join(root, 'data');
  const password = crypto.randomUUID();
  const marker = 'm02_' + crypto.randomBytes(8).toString('hex');
  const port = crypto.randomInt(49152, 64000);
  const pw = path.join(root, 'pw');
  const run = (name, args) => execFileSync(path.join(bin, name), args, {
    windowsHide: true, stdio: 'ignore', timeout: name === 'initdb' ? 120000 : 65000
  });
  let started = false;
  const clients = new Set();
  const disconnects = new Map();
  function close(client) {
    if (!disconnects.has(client)) disconnects.set(client, client.end());
    return disconnects.get(client);
  }
  try {
    fs.writeFileSync(pw, password + '\n', { mode: 0o600 });
    run('initdb', ['--no-sync','-D',data,'-U',marker,'-A','scram-sha-256','--pwfile',pw,'--no-locale','-E','UTF8']);
    fs.unlinkSync(pw);
    run('pg_ctl',['-D',data,'-l',path.join(root,'log'),'-o',
      '-h 127.0.0.1 -p ' + port + ' -c cluster_name=' + marker,'-w','start']);
    started = true;
    const connect = async database => {
      const c = new Client({database,host:'127.0.0.1',port,user:marker,password,ssl:false,connectionTimeoutMillis:4000});
      clients.add(c);
      c.once('end', () => clients.delete(c));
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
      // Contact locks use the shared runtime and a separate transaction from the restricted writer.
      const sharedPool=require('../src/shared/db/db');
      const pool={query:a.query.bind(a),connect:async()=>({query:b.query.bind(b),release(){}})};
      t.mock.method(require('../src/shared/db/bookingPools'),'getBookingPool',()=>pool);
      t.mock.method(sharedPool,'connect',async()=>{
        const identity=await connect('postgres');
        return {query:identity.query.bind(identity),release(){close(identity);}};
      });
      await a.query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
      await a.query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
      await a.query(`ALTER TABLE booking_passcodes DROP CONSTRAINT booking_passcodes_booking_id_fkey,
        ADD FOREIGN KEY(booking_id) REFERENCES bookings(id) ON DELETE CASCADE;
        INSERT INTO pods(name,status) VALUES ('fixture','AVAILABLE')`);
      const legacy = `INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at)
        SELECT '20000000-0000-4000-8000-000000000001',id,'SOLO','2090-01-11 05:00+0530',
        '2090-01-11 06:00+0530',100,now()+interval '5 minutes' FROM pods LIMIT 1 RETURNING id`;
      const {readiness}=require('../src/modules/booking/repositories/bookingReadiness');
      assert.equal(await readiness(a),'legacy');
      const old = (await a.query(legacy)).rows[0].id;
      for(const file of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
        '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline'])
        await a.query(read('migrations/'+file+'.sql'));
      await a.query(`INSERT INTO group_booking_workflows(booking_id,original_total,invitation_expires_at,confirmation_expires_at)
        SELECT id,total_amount,hold_expires_at,hold_expires_at+interval '5 minutes' FROM bookings WHERE id=$1`,[old]);
      const {createAdminBookingRepository}=require('../src/modules/booking-reporting/repositories/adminBookingRepository');
      const {createAdminBookingCalendarService}=require('../src/modules/booking-reporting/services/adminBookingCalendarService');
      const reader=client=>({connect:async()=>({query:client.query.bind(client),release(){}})});
      const calendar=(client,date,view='day')=>createAdminBookingCalendarService(
        createAdminBookingRepository(reader(client)))({podId:fixturePod,date,view});
      const fixturePod=(await a.query('SELECT id FROM pods LIMIT 1')).rows[0].id;
      const checkLegacy=async()=>{
        const repo=require('../src/modules/booking/repositories/bookingRepository');
        const service=require('../src/modules/booking/services/bookingService');
        const date='2090-01-11';
        const {options,data}=await service.getCustomerOptions({date,repository:{
          getDatedDurations:d=>repo.getDatedDurations(d,reader(a),true)}});
        assert.equal(options.lastDate,null);
        assert.equal(data[0].durationMinutes,60);
        const snapshot=await repo.getAvailabilitySnapshot({podId:fixturePod,date,weekday:new Date(date).getUTCDay()},reader(a));
        assert.equal(require('../src/modules/booking/services/customerOptions').customerOptions(snapshot,date).selectionKey,options.selectionKey);
        assert.equal((await calendar(a,date)).days[0].availableSlots[0].durationMinutes,60);
      };
      await checkLegacy();
      for(const sql of migrations) await a.query(sql);
      assert.equal((await a.query('SELECT confirmation_expires_at-invitation_expires_at AS gap FROM group_booking_workflows')).rows[0].gap.minutes,5);
      await a.query('DELETE FROM group_booking_workflows WHERE booking_id=$1',[old]);
      assert.equal(await readiness(a),'additive');
      await checkLegacy();
      const pass = `INSERT INTO booking_passcodes(booking_id,passcode_hash,status,valid_from,valid_until)
        SELECT id,'fixture','ACTIVE',start_time,end_time FROM bookings WHERE id=$1`;
      await a.query(pass,[old]);
      await assert.rejects(a.query(pass,[old]),{code:'23505'});
      const anchor = async()=> (await a.query('SELECT created_at::text FROM booking_passcodes')).rows[0].created_at;
      const before=await anchor();
      await a.query("UPDATE booking_passcodes SET status='REVOKED'");
      assert.equal(await anchor(),before);
      for(const sql of ["UPDATE booking_passcodes SET created_at=now()+interval '1 hour'",
        "UPDATE booking_passcodes SET booking_id=gen_random_uuid()", "DELETE FROM booking_passcodes",
        "TRUNCATE booking_passcodes","UPDATE bookings SET configuration_decided_at=now()"])
        await assert.rejects(a.query(sql),{code:'23514'});
      await a.query('DELETE FROM bookings WHERE id=$1',[old]);
      assert.equal((await a.query('SELECT * FROM booking_passcodes')).rowCount,0);
      await a.query(legacy);
      const seed=`INSERT INTO ${table}(id,change_id,revision_number,event_type,recorded_at,activates_at,changes)
        VALUES ($1,$2,1,'BASELINE',$3,$3,$4)`;
      const args=[base.id,base.change,base.recorded,{...base.changes,groupSharedDeadlineMinutes:9}];
      await assert.rejects(a.query(seed,args),{code:'42501'});
      await a.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
      await a.query(seed,args);
      assert.equal(await readiness(a),'transition');
      await checkLegacy();
      await a.query(legacy);
      await a.query(`INSERT INTO ${table}(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
        VALUES(gen_random_uuid(),2,'PUBLISH','2025-01-02 UTC','2025-01-02 UTC','{"soloHoldMinutes":6}',
          '10000000-0000-4000-8000-000000000001','fixture'),
        (gen_random_uuid(),3,'PUBLISH','2025-01-03 UTC','2090-01-10 00:00+0530','{"changeoverDurationMinutes":20}',
          '10000000-0000-4000-8000-000000000001','fixture');
        UPDATE booking_settings SET configuration_version=3;
        ALTER TABLE ${table} ENABLE TRIGGER booking_publication_disabled;
        CREATE ROLE fitpod_booking_v4 LOGIN;
        GRANT SELECT ON bookings,pods,booking_settings,booking_configuration_revisions TO fitpod_booking_v4;
        GRANT SELECT(booking_id,created_at) ON booking_passcodes TO fitpod_booking_v4;
        GRANT UPDATE(id) ON booking_settings TO fitpod_booking_v4;
        GRANT UPDATE(status,payment_status,hold_expires_at) ON bookings TO fitpod_booking_v4;
        GRANT EXECUTE ON FUNCTION public.issue_booking TO fitpod_booking_v4`);
      await b.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
      const issue = `SELECT id,configuration_revision,occupied_until-end_time AS buffer,
        hold_expires_at-configuration_decided_at AS deadline FROM public.issue_booking(
        '20000000-0000-4000-8000-000000000001',(SELECT id FROM pods LIMIT 1),'SOLO',
        '2090-01-12 05:00+0530','2090-01-12 06:00+0530',100,3,20,60,6)`;
      await assert.rejects(b.query(issue),{code:'42501'});
      await a.query("CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'");
      await assert.rejects(a.query(legacy),{code:'42501'});
      await assert.rejects(b.query(legacy),{code:'42501'});
      await assert.rejects(readiness(b),{code:'BOOKING_NOT_READY',statusCode:503,bookingCheck:'INCOMPLETE_COMMITMENTS'});
      await a.query("BEGIN");
      await a.query("CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'");
      await a.query("UPDATE bookings SET status='EXPIRED'");
      const due=(await a.query(legacy)).rows[0].id;
      await a.query(`UPDATE bookings SET hold_expires_at=now()-interval '1 minute',
        occupied_until=end_time+interval '15 minutes',paid_cancellation_window_minutes_snapshot=60
        WHERE id=$1`,[due]);
      await a.query("CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'");
      await a.query('COMMIT');
      assert.equal(await readiness(b),'versioned');
      await a.query('GRANT SELECT ON booking_pricing_rules TO fitpod_booking_v4');
      const service=require('../src/modules/booking/services/bookingService');
      const repository=require('../src/modules/booking/repositories/bookingRepository');
      const date='2090-01-12';
      const podId=(await b.query('SELECT id FROM pods LIMIT 1')).rows[0].id;
      const [duration]=await service.getBookingDurations({date});
      const availability=()=>service.getBookingAvailability({date,podId,durationId:duration.id});
      const slots=await availability();
      const choices=await service.getCustomerOptions({date});
      assert.equal(choices.options.selectionKey,slots.selectionKey);
      assert.equal(choices.options.lastDate,null);
      assert.equal(choices.data[0].id,duration.id);
      assert.ok(Number.isFinite(Date.parse(slots.serverNow)));
      assert.equal(slots.changeoverDurationMinutes,20);
      assert.ok(slots.slots.length>0);
      await a.query(`GRANT UPDATE(id) ON pods TO fitpod_booking_v4;
        GRANT SELECT ON customer_profiles,booking_participants TO fitpod_booking_v4;
        GRANT SELECT(id) ON users TO fitpod_booking_v4;
        GRANT UPDATE(status) ON booking_participants TO fitpod_booking_v4;
        GRANT UPDATE(updated_at) ON bookings TO fitpod_booking_v4;
        GRANT INSERT ON booking_price_breakdowns TO fitpod_booking_v4`);
      await a.query(`CREATE ROLE fitpod_shared_runtime NOLOGIN;
        GRANT SELECT(id,email,name,deleted_at), UPDATE(id) ON users TO fitpod_shared_runtime;
        GRANT SELECT(id,user_id) ON customer_profiles TO fitpod_shared_runtime`);
      await assert.rejects(b.query('SELECT email FROM users'), { code: '42501' });
      const identityPool = { async connect() {
        const identity = await connect('postgres');
        try {
          await identity.query('SET SESSION AUTHORIZATION fitpod_shared_runtime');
          const { rows: [role] } = await identity.query('SELECT current_user AS current, session_user AS session');
          assert.deepEqual(role, { current: 'fitpod_shared_runtime', session: 'fitpod_shared_runtime' });
          await assert.rejects(identity.query('SELECT password_hash FROM users'), { code: '42501' });
          return { query: identity.query.bind(identity), release: () => { close(identity); } };
        } catch (error) {
          await identity.end();
          throw error;
        }
      } };
      const c=await connect('postgres');
      try {
        await c.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
        const connections=[b,c];
        const hook=t.mock.method(pool,'connect',async()=>{
          const client=connections.shift();
          return {query:client.query.bind(client),release(){connections.push(client);}};
        });
        const solo=()=>service.createBooking({userId:'10000000-0000-4000-8000-000000000001',podId,
          bookingType:'SOLO',startTime:'2090-01-14T09:00:00+05:30',durationId:duration.id},
          { repository: { ...repository, createBookingHold: args => repository.createBookingHold(args, pool, { identityPool }) } });
        const results=await Promise.allSettled([solo(),solo()]);
        assert.equal(results.filter(r=>r.status==='fulfilled').length,1,results[0].reason?.stack);
        assert.equal(results.find(r=>r.status==='rejected').reason.statusCode,409);
        const {booking}=results.find(r=>r.status==='fulfilled').value;
        assert.equal(booking.configuration_revision,'3');
        assert.equal(booking.paid_cancellation_window_minutes_snapshot,60);
        assert.equal(Number(booking.total_amount),1500);
        assert.equal(booking.hold_expires_at-booking.configuration_decided_at,360000);
        assert.equal(booking.occupied_until-booking.end_time,1200000);
        hook.mock.restore();
      } finally {await c.end();}
      assert.equal((await service.getBookingAvailability({date:'2090-01-09',podId,durationId:duration.id})).changeoverDurationMinutes,15);
      for(const bad of ['2,20,60,6','3,15,60,6','3,20,60,NULL','3,20,75,6'])
        await assert.rejects(b.query(issue.replace('3,20,60,6',bad)),{code:'23514'});
      const row=(await b.query(issue)).rows[0];
      assert.equal(row.buffer.minutes,20);
      assert.ok((await availability()).slots.length<slots.slots.length);
      assert.equal(row.deadline.minutes,6);
      const {timeline}=require('../src/modules/booking/services/bookingConfigurationResolver');
      const {rows:[decision]}=await a.query(`SELECT configuration_revision::text AS version,
        to_char(configuration_decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at
        FROM bookings WHERE id=$1`,[row.id]);
      await coordinated(a,false,async({rows})=>{
        const replay=timeline(rows,decision).resolve('2090-01-12');
        assert.equal(replay.changeoverDurationMinutes,20);
        assert.equal(replay.soloHoldMinutes,6);
      });
      for(const change of ['configuration_revision=1','configuration_decided_at=now()', 'end_time=end_time+interval \'1 minute\''])
        await assert.rejects(a.query('UPDATE bookings SET '+change+' WHERE id=$1',[row.id]),{code:'23514'});
      await a.query('GRANT SELECT,INSERT ON group_booking_workflows TO fitpod_booking_v4');
      await assert.rejects(b.query(issue.replace("'SOLO'","'SHARED'").replaceAll('2090-01-12','2090-01-13')
        .replace('3,20,60,6','3,20,60,9')),{code:'23514'});
      await b.query('BEGIN');
      const shared=(await b.query(issue.replace("'SOLO'","'SHARED'").replaceAll('2090-01-12','2090-01-13')
        .replace('3,20,60,6','3,20,60,9'))).rows[0];
      await b.query(`INSERT INTO group_booking_workflows(booking_id,original_total,invitation_expires_at,
        confirmation_expires_at,single_deadline,protocol_version,request_key,request_fingerprint)
        SELECT id,total_amount,hold_expires_at,hold_expires_at,true,2,gen_random_uuid(),'fixture'
        FROM bookings WHERE id=$1`,[shared.id]);
      await b.query('COMMIT');
      await assert.rejects(a.query("UPDATE group_booking_workflows SET phase='CANCELLED'"),{code:'42501'});
      assert.equal(shared.deadline.minutes,9);
      await a.query(`INSERT INTO wallets(customer_id,balance) SELECT id,50000 FROM customer_profiles;
        INSERT INTO customer_friend_requests(sender_customer_id,receiver_customer_id,status)
          VALUES('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','ACCEPTED');
        GRANT SELECT ON users,customer_friend_requests,wallets TO fitpod_booking_v4;
        GRANT UPDATE(status) ON customer_friend_requests TO fitpod_booking_v4;
        GRANT SELECT,INSERT ON group_booking_workflows,group_booking_participant_terms,
          group_booking_round_authorizations,group_booking_events,booking_participants TO fitpod_booking_v4`);
      const group=require('../src/modules/booking/services/groupBookingService');
      const input={userId:'10000000-0000-4000-8000-000000000001',podId,durationId:duration.id,
        startTime:'2090-01-16T09:00:00+05:30',requestKey:crypto.randomUUID(),amountCents:75000,
        inviteeCustomerProfileIds:['20000000-0000-4000-8000-000000000002']};
      const create=()=>group.createGroupBooking(input,{executor:pool});
      const created=await create();
      assert.equal((await create()).booking.id,created.booking.id);
      const deadlines=await b.query(`SELECT FROM bookings b JOIN group_booking_workflows g ON b.id=g.booking_id
        WHERE b.id=$1 AND g.single_deadline AND g.invitation_expires_at=g.confirmation_expires_at
        AND g.invitation_expires_at=b.hold_expires_at AND b.hold_expires_at=b.configuration_decided_at+interval '9 minutes'`,[created.booking.id]);
      assert.equal(deadlines.rowCount,1);
      await a.query(`GRANT SELECT,UPDATE ON payments TO fitpod_booking_v4;
        GRANT UPDATE(updated_at) ON bookings TO fitpod_booking_v4;
        GRANT SELECT ON booking_participants TO fitpod_booking_v4;
        GRANT INSERT ON booking_passcodes TO fitpod_booking_v4`);
      await b.query(`INSERT INTO booking_participants(booking_id,customer_id,status,split_amount)
        SELECT $1,id,'ACCEPTED',50 FROM customer_profiles ORDER BY id LIMIT 2`,[shared.id]);
      await a.query(`INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
        SELECT customer_id,id,'BOOKING',total_amount,'PAYHERE','BK-fixture','PENDING' FROM bookings WHERE id=$1`,[shared.id]);
      const prior=process.env.ACCESS_PASSCODE_ENCRYPTION_KEY;
      process.env.ACCESS_PASSCODE_ENCRYPTION_KEY=crypto.randomUUID();
      t.after(()=>{ if(prior===undefined) delete process.env.ACCESS_PASSCODE_ENCRYPTION_KEY;
        else process.env.ACCESS_PASSCODE_ENCRYPTION_KEY=prior; });
      const {processNotification}=require('../src/modules/booking/repositories/bookingPayhereRepository');
      const captureTarget = async orderId => (await b.query(
        'SELECT id, booking_id, customer_id, amount FROM payments WHERE merchant_order_id=$1', [orderId]
      )).rows[0];
      const notify=async()=>processNotification({orderId:'BK-fixture',amount:100,currency:'LKR',statusCode:2,paymentId:'fixture',expected:await captureTarget('BK-fixture')});
      await a.query(`GRANT SELECT ON booking_price_breakdowns,group_booking_round_two_requests TO fitpod_booking_v4;
        GRANT UPDATE(phase,ready_at,confirmed_by) ON group_booking_workflows TO fitpod_booking_v4;
        GRANT UPDATE(accepted_at,split_amount) ON booking_participants TO fitpod_booking_v4;
        GRANT UPDATE ON wallets TO fitpod_booking_v4;
        GRANT SELECT,INSERT ON wallet_transactions TO fitpod_booking_v4;
        GRANT INSERT ON payments TO fitpod_booking_v4`);
      const rounds=require('../src/modules/booking/repositories/twoRoundGroupRepository');
      await rounds.respondTwoRound({bookingId:created.booking.id,customerId:input.inviteeCustomerProfileIds[0],
        round:1,response:'ACCEPTED',amountCents:75000},pool);
      assert.equal((await rounds.processTwoRound(created.booking.id,pool)).phase,'SETTLED');
      await rounds.processTwoRound(created.booking.id,pool);
      assert.equal((await a.query('SELECT FROM payments WHERE booking_id=$1',[created.booking.id])).rowCount,2);
      assert.equal((await a.query('SELECT FROM booking_passcodes WHERE booking_id=$1',[created.booking.id])).rowCount,1);
      await a.query('UPDATE booking_settings SET configuration_version=4');
      await a.query('REVOKE INSERT ON booking_passcodes FROM fitpod_booking_v4');
      await assert.rejects(notify(),{code:'42501'});
      assert.equal((await a.query("SELECT status FROM payments WHERE merchant_order_id='BK-fixture'")).rows[0].status,'PENDING');
      await a.query('GRANT INSERT ON booking_passcodes TO fitpod_booking_v4');
      assert.equal((await notify()).outcome,'paid');
      assert.equal((await notify()).outcome,'already_processed');
      assert.equal((await a.query('SELECT FROM booking_passcodes WHERE booking_id=$1',[shared.id])).rowCount,1);
      await assert.rejects(b.query(issue),{code:'23514'});
      await b.query("UPDATE bookings SET status='EXPIRED' WHERE id=$1",[row.id]);
      await assert.rejects(b.query("UPDATE bookings SET status='PENDING' WHERE id=$1",[row.id]),{code:'23514'});
      await a.query(`ALTER TABLE ${table} DISABLE TRIGGER booking_publication_disabled;
        INSERT INTO ${table}(change_id,revision_number,event_type,recorded_at,activates_at,changes,created_by,actor_display_name)
        VALUES(gen_random_uuid(),4,'PUBLISH',now(),now(),'{"paidCancellationWindowMinutes":75}',
          '10000000-0000-4000-8000-000000000001','fixture');
        ALTER TABLE ${table} ENABLE TRIGGER booking_publication_disabled`);
      const createSolo = args => service.createBooking(args, { repository: {
        ...repository, createBookingHold: hold => repository.createBookingHold(hold, pool, { identityPool }),
      } });
      const cancel=require('../src/modules/booking/services/paidBookingCancellationService');
      const runtime={mode:'WALLET_REFUND',enabled:true,schemaReady:true,executor:pool};
      const next=await createSolo({userId:input.userId,podId,bookingType:'SOLO',
        startTime:'2090-01-18T09:00:00+05:30',durationId:duration.id});
      const unpaid=await createSolo({userId:input.userId,podId,bookingType:'SOLO',
        startTime:'2090-01-19T09:00:00+05:30',durationId:duration.id});
      assert.equal((await repository.cancelBookingHold({bookingId:unpaid.booking.id,userId:input.userId})).cancelled,true);
      await repository.payBookingWithWallet({bookingId:next.booking.id,userId:input.userId});
      const historyReader=t.mock.method(pool,'query',b.query.bind(b));
      try {
        const history=await service.getMyBookings(input.userId);
        const confirmed=history.find(item=>item.id===next.booking.id);
        assert.equal(confirmed.status,'CONFIRMED');
        assert.equal(confirmed.payment_status,'COMPLETED');
        assert.equal(Number(confirmed.total_amount),1500);
        assert.equal(history.find(item=>item.id===unpaid.booking.id).status,'CANCELLED');
        assert.equal(history.find(item=>item.id===created.booking.id).status,'CONFIRMED');
      } finally {historyReader.mock.restore();}
      for(const [id,minutes] of [[created.booking.id,60],[next.booking.id,75]]) {
        const preview=await cancel.getPaidCancellationPreview(id,created.booking.customer_id,runtime);
        const anchor=(await a.query('SELECT created_at FROM booking_passcodes WHERE booking_id=$1',[id])).rows[0];
        assert.equal(preview.deadline-anchor.created_at,minutes*60000);
      }
      await a.query(read('migrations/20261210_paid_booking_refunds.sql'));
      await a.query(read('migrations/20261211_allow_wallet_refund_credits.sql'));
      await a.query(`GRANT SELECT,INSERT,UPDATE(id) ON booking_payment_refunds TO fitpod_booking_v4;
        GRANT SELECT(status),UPDATE(status) ON booking_passcodes TO fitpod_booking_v4;
        GRANT UPDATE(cancelled_at,cancellation_reason) ON bookings TO fitpod_booking_v4`);
      const raceClient=await connect('postgres');
      try {
        await raceClient.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
        const clients=[b,raceClient];
        const checkout=t.mock.method(pool,'connect',async()=>{
          const conn=clients.shift();
          assert.ok(conn);
          return {query:conn.query.bind(conn),release(){clients.push(conn);}};
        });
        const soloAt=day=>createSolo({userId:input.userId,podId,bookingType:'SOLO',
          startTime:day+'T09:00:00+05:30',durationId:duration.id});
        const groupAt=day=>group.createGroupBooking({...input,startTime:day+'T09:00:00+05:30',
          requestKey:crypto.randomUUID()},{executor:pool});
        for(const pair of [[soloAt,groupAt],[groupAt,groupAt]]) {
          const day=pair[0]===soloAt?'2090-01-20':'2090-01-21';
          const results=await Promise.allSettled(pair.map(fn=>fn(day)));
          assert.equal(results.filter(r=>r.status==='fulfilled').length,1,results[0].reason?.stack);
          assert.equal(results.find(r=>r.status==='rejected').reason.statusCode,409);
        }
        const late=await Promise.allSettled([repository.expireBookingHolds(),
          repository.payBookingWithWallet({bookingId:due,userId:input.userId})]);
        assert.equal(late[0].status,'fulfilled');
        assert.equal(late[1].status,'rejected');
        assert.equal((await a.query('SELECT status FROM bookings WHERE id=$1',[due])).rows[0].status,'EXPIRED');
        assert.equal((await a.query('SELECT FROM payments WHERE booking_id=$1',[due])).rowCount,0);
        const callbacks=await soloAt('2090-01-24');
        await a.query(`INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
          SELECT customer_id,id,'BOOKING',total_amount,'PAYHERE','BK-expiry','PENDING' FROM bookings WHERE id=$1`,
        [callbacks.booking.id]);
        const confirm=async()=>processNotification({orderId:'BK-expiry',amount:1500,currency:'LKR',statusCode:2,paymentId:'fixture-2',expected:await captureTarget('BK-expiry')});
        const verified=await Promise.all([confirm(),repository.expireBookingHolds()]);
        assert.equal(verified[0].outcome,'paid');
        const other=await soloAt('2090-01-25');
        await a.query(`INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
          SELECT customer_id,id,'BOOKING',total_amount,'PAYHERE','BK-pending','PENDING' FROM bookings WHERE id=$1`,
        [other.booking.id]);
        const cancelling=await Promise.allSettled([cancel.cancelPaidBooking(other.booking.id,input.userId,runtime),
          processNotification({orderId:'BK-pending',amount:1500,currency:'LKR',statusCode:0})]);
        assert.equal(cancelling[0].reason.statusCode,409);
        assert.equal(cancelling[1].value.outcome,'pending');
        await processNotification({orderId:'BK-pending',amount:1500,currency:'LKR',statusCode:-1});
        const settleInput={...input,startTime:'2090-01-26T09:00:00+05:30',requestKey:crypto.randomUUID()};
        const settle=await group.createGroupBooking(settleInput,{executor:pool});
        await rounds.respondTwoRound({bookingId:settle.booking.id,customerId:input.inviteeCustomerProfileIds[0],
          round:1,response:'ACCEPTED',amountCents:75000},pool);
        const settled=await Promise.all([rounds.processTwoRound(settle.booking.id,pool),repository.expireBookingHolds()]);
        assert.equal(settled[0].phase,'SETTLED');
        const refunds=await Promise.all([1,2].map(()=>cancel.cancelPaidBooking(next.booking.id,input.userId,runtime)));
        assert.equal(refunds.filter(r=>r.already_cancelled).length,1);
        assert.equal((await a.query('SELECT FROM booking_payment_refunds WHERE booking_id=$1',[next.booking.id])).rowCount,1);
        const retry=await Promise.all([notify(),notify()]);
        assert.ok(retry.every(r=>r.outcome==='already_processed'));
        const file=require.resolve('../src/modules/booking/services/bookingConfigurationPublication');
        const localRequire=require('node:module').createRequire(file);
        const fixture={};
        require('node:vm').compileFunction(fs.readFileSync(file,'utf8'),['module','require'])(
          fixture,name=>name==='../config/bookingRulesPolicy'?{...policy,publicationEnabled:true}:localRequire(name));
        const actor={role:'ADMIN',userId:input.userId,displayName:'Fixture'};
        const change=crypto.randomUUID();
        const command=(version,type,changes,extra={})=>({id:crypto.randomUUID(),change,type,
          expectedVersion:String(version),changes,...extra});
        const publish=cmd=>fixture.exports.publish(a,cmd,actor);
        const future=command(4,'PUBLISH',{changeoverDurationMinutes:25},{effectiveDate:'2090-02-01'});
        const replace=command(5,'REPLACE',{changeoverDurationMinutes:30},
          {previous:future.id,effectiveDate:'2090-02-01'});
        const remove=command(6,'CANCEL',{},{previous:replace.id});
        await a.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
        try {
          for(const [index,event] of [future,replace,remove].entries()) {
            // Hold the first service after it has taken the real row lock.
            // The other service must wait in PostgreSQL before the first may commit.
            const writerFirst=index===1;
            const writer=clients[0];
            const observer=clients[1];
            const first=writerFirst?writer:a;
            const second=writerFirst?a:writer;
            const run=first.query.bind(first);
            let signal,release;
            const acquired=new Promise(resolve=>{signal=resolve;});
            const resume=new Promise(resolve=>{release=resolve;});
            const lockHook=t.mock.method(first,'query',async(sql,...args)=>{
              const result=await run(sql,...args);
              if(sql.includes('FROM public.booking_settings WHERE id=1 FOR ')) {
                signal();
                await resume;
              }
              return result;
            });
            const reserve=()=>soloAt('2090-02-0'+(index+2));
            const firstWork=writerFirst?reserve():publish(event);
            await Promise.race([acquired,firstWork.then(()=>assert.fail('Settings lock absent'))]);
            const secondWork=writerFirst?publish(event):reserve();
            let waiting=false;
            try {
              for(let i=0;i<100 && !waiting;i++) {
                waiting=(await observer.query('SELECT $2::int=ANY(pg_blocking_pids($1)) AS blocked',
                  [second.processID,first.processID])).rows[0].blocked;
                if(!waiting) await new Promise(resolve=>setTimeout(resolve,10));
              }
            } finally {release();lockHook.mock.restore();}
            const [issued,publication]=await Promise.all(writerFirst?[firstWork,secondWork]:[secondWork,firstWork]);
            assert.ok(waiting);
            assert.equal(Number(issued.booking.configuration_revision),index+(writerFirst?4:5));
            const version=Number(issued.booking.configuration_revision);
            assert.equal(Number(publication.version),5+index);
            assert.ok([4+index,5+index].includes(version));
            assert.equal(issued.booking.occupied_until-issued.booking.end_time,
              ({4:20,5:25,6:30,7:20})[version]*60000);
          }
        } finally {await a.query('ALTER TABLE '+table+' ENABLE TRIGGER booking_publication_disabled');}
        await coordinated(a,false,async({rows})=>{
          assert.equal(timeline(rows,decision).resolve(date).paidCancellationWindowMinutes,60);
        });
        // Force a real deadlock between isolated test transactions, then reuse both sessions.
        await Promise.all([b.query('BEGIN'),raceClient.query('BEGIN')]);
        await b.query('SELECT pg_advisory_xact_lock(1001)');
        await raceClient.query('SELECT pg_advisory_xact_lock(1002)');
        const deadlock=await Promise.allSettled([b.query('SELECT pg_advisory_xact_lock(1002)'),
          raceClient.query('SELECT pg_advisory_xact_lock(1001)')]);
        assert.equal(deadlock.filter(r=>r.reason?.code==='40P01').length,1);
        await Promise.all([b.query('ROLLBACK'),raceClient.query('ROLLBACK')]);
        await soloAt('2090-02-07');
        checkout.mock.restore();
        const broken=await connect('postgres');
        broken.on('error',()=>{});
        try {
          await broken.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
          const disconnect=t.mock.method(pool,'connect',async()=>({release(){},async query(sql,params){
            const result=await broken.query(sql,params);
            if(sql.includes('INSERT INTO booking_price_breakdowns')) await broken.end();
            return result;
          }}));
          const beforeFailure=(await a.query('SELECT count(*) AS n FROM bookings')).rows[0].n;
          await assert.rejects(soloAt('2090-02-08'));
          disconnect.mock.restore();
          assert.equal((await a.query('SELECT count(*) AS n FROM bookings')).rows[0].n,beforeFailure);
          await soloAt('2090-02-08');
        } finally {await broken.end();}
        // Reuse the scoped publisher only on this verified disposable database.
        const newDuration=crypto.randomUUID();
        const cleaning=crypto.randomUUID();
        const effectiveDate='2090-03-01';
        const weekday=d=>new Date(d).getUTCDay();
        const amendment=command(7,'PUBLISH',{
          availabilityIntervalMinutes:30,changeoverDurationMinutes:10,
          durations:{[duration.id]:{active:false},[newDuration]:{minutes:45,order:2,active:true}},
          hours:{[weekday(effectiveDate)]:[['08:00','15:00']],[weekday('2090-03-02')]:[]},
          cleaning:{[cleaning]:{period:['09:00','10:00'],weekday:weekday(effectiveDate),active:true}},
          exceptions:{'2090-03-03':{period:null,reason:'Fixture closure'}}
        },{effectiveDate,change:crypto.randomUUID()});
        const queryDay=date=>service.getBookingAvailability({date,podId,durationId:newDuration});
        const oldSlots=await service.getBookingAvailability({date:effectiveDate,podId,durationId:duration.id});
        assert.ok(oldSlots.slots.length);
        await a.query('ALTER TABLE '+table+' DISABLE TRIGGER booking_publication_disabled');
        try {
          await publish(amendment);
          const fresh=await connect('postgres');
          try {
            await fresh.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
            const {schedule}=require('../src/modules/booking/repositories/bookingSchedule');
            await fresh.query('BEGIN');
            assert.equal((await schedule(fresh,effectiveDate)).decision.version,'8');
            await fresh.query('COMMIT');
          } finally {await fresh.end();}
          const selection=await queryDay(effectiveDate);
          assert.equal(selection.durationMinutes,45);
          const revised=await service.getCustomerOptions({date:effectiveDate});
          assert.equal(revised.options.selectionKey,selection.selectionKey);
          assert.deepEqual(revised.data.map(d=>d.id),[newDuration]);
          await assert.rejects(createSolo({userId:input.userId,podId,bookingType:'SOLO',
            selectionKey:oldSlots.selectionKey,startTime:selection.slots[0].startTime,durationId:newDuration}),
            {statusCode:409, message:/settings changed/});
          assert.equal(selection.availabilityIntervalMinutes,30);
          assert.equal(selection.changeoverDurationMinutes,10);
          assert.equal(selection.slots[0].startTime,'2090-03-01T02:30:00.000Z');
          assert.equal(selection.slots[1].startTime,'2090-03-01T04:30:00.000Z');
          assert.equal(selection.slots[0].price,1125);
          assert.deepEqual((await queryDay('2090-03-02')).slots,[]);
          assert.deepEqual((await queryDay('2090-03-03')).slots,[]);
          await assert.rejects(soloAt(effectiveDate),{statusCode:400});
          await assert.rejects(createSolo({userId:input.userId,podId,bookingType:'SOLO',
            startTime:effectiveDate+'T09:00:00+05:30',durationId:newDuration}),{statusCode:409});
          const selected=await createSolo({userId:input.userId,podId,bookingType:'SOLO',
            selectionKey:selection.selectionKey,startTime:selection.slots[0].startTime,durationId:newDuration});
          assert.equal(selected.booking.occupied_until-selected.booking.end_time,600000);
          const readAfterLaunch=()=>JSON.parse(execFileSync(process.execPath,
            [path.join(__dirname,'fixtures','bookingRestartRead.js')],{
              input:JSON.stringify({marker,port,password,data,date:effectiveDate,id:selected.booking.id}),
              windowsHide:true,timeout:30000,encoding:'utf8',
              env:{...process.env,NODE_ENV:'test',DATABASE_URL:'postgres://127.0.0.1:1/test'}
            }));
          const original=readAfterLaunch();
          assert.deepEqual(original,{selectionKey:selection.selectionKey,id:selected.booking.id,
            occupied_until:selected.booking.occupied_until.toISOString(),hold_expires_at:selected.booking.hold_expires_at.toISOString()});
          assert.deepEqual(readAfterLaunch(),original);
          await a.query('GRANT SELECT ON users,operating_hours,cleaning_windows,booking_schedule_exceptions,booking_durations,group_booking_participant_terms TO fitpod_booking_v4');
          const week=await calendar(b,effectiveDate,'week');
          const changedDay=week.days.find(day=>day.date===effectiveDate);
          assert.equal(changedDay.availableSlots[0].durationMinutes,45);
          assert.equal(changedDay.cleaningWindows[0].startTime,'2090-03-01T03:30:00.000Z');
          const buffer=changedDay.changeoverBuffers.find(row=>row.bookingId===selected.booking.id);
          assert.equal(Date.parse(buffer.endTime)-Date.parse(buffer.startTime),600000);
          assert.deepEqual((await calendar(b,'2090-03-02')).days[0].operatingHours,[]);
          assert.equal((await calendar(b,'2090-03-03')).days[0].scheduleException.reason,'Fixture closure');
          const groupRequest={...input,startTime:'2090-02-11T09:00:00+05:30',requestKey:crypto.randomUUID()};
          const pending=await group.createGroupBooking(groupRequest,{executor:pool});
          await rounds.respondTwoRound({bookingId:pending.booking.id,customerId:input.inviteeCustomerProfileIds[0],
            round:1,response:'ACCEPTED',amountCents:75000},pool);
          const [settlement]=await Promise.all([rounds.processTwoRound(pending.booking.id,pool),
            publish(command(8,'PUBLISH',{maxAdvanceBookingDays:1,groupSharedDeadlineMinutes:10},
              {change:crypto.randomUUID()}))]);
          assert.equal(settlement.phase,'SETTLED');
          await assert.rejects(queryDay(effectiveDate),{statusCode:400});
          const blocked=await service.getCustomerOptions({date:effectiveDate});
          assert.equal(blocked.options.allowed,false);
          const restricted=(await calendar(b,effectiveDate)).days[0];
          assert.equal(restricted.availableSlots[0].slots.length,0);
          assert.ok(restricted.events.some(row=>row.id===selected.booking.id));
          assert.equal(blocked.options.maxAdvanceBookingDays,1);
          assert.deepEqual(blocked.data,[]);
          await assert.rejects(soloAt('2090-02-12'),{statusCode:400});
          assert.equal((await group.createGroupBooking(groupRequest,{executor:pool})).booking.id,pending.booking.id);
        } finally {await a.query('ALTER TABLE '+table+' ENABLE TRIGGER booking_publication_disabled');}
      } finally {await raceClient.end();}
      if (process.env.FITPOD_BOOKING_CONNECTED_TEST === '1') {
        await require('./fixtures/connectedBookingCustomer')(t, {
          owner: a, pool, connect, podId,
        });
      }
      await a.query("CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'");
      await assert.rejects(readiness(a),{code:'BOOKING_NOT_READY'});
      await assert.rejects(calendar(b,date),{code:'BOOKING_NOT_READY'});
      await assert.rejects(service.getCustomerOptions({date}),{code:'BOOKING_NOT_READY'});
      await assert.rejects(a.query(legacy),{code:'42501'});
      await assert.rejects(a.query(seed,args),{code:'42501'});
      assert.equal(policy.publicationEnabled,false);
      await assert.rejects(production.publish(a,{},{}),/PUBLICATION_DISABLED/);
    } finally { await Promise.all([a.end(),b.end()]); }
  } finally {
    try {
      await Promise.all([...clients].map(close));
    } finally {
      // A failed initdb can leave a partial directory without a running server.
      if (started || fs.existsSync(path.join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','fast','-w','stop']);
      if (!fs.existsSync(path.join(data,'postmaster.pid')) && fs.existsSync(root)) {
        const resolved = fs.realpathSync(root);
        assert.equal(path.dirname(resolved), fs.realpathSync(path.dirname(root)));
        assert.equal(path.basename(resolved), path.basename(root));
        assert.match(path.basename(resolved), /^fitpod-m02-/);
        await fs.promises.rm(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 300 });
      }
      assert.equal(fs.existsSync(root),false);
    }
  }
});
