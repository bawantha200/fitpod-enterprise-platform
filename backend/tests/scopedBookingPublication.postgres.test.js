'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { compileFunction } = require('node:vm');
const { createRequire } = require('node:module');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { base, duration } = require('./fixtures/bookingTimeline');
const { schedule, calendarSchedule } = require('../src/modules/booking/repositories/bookingSchedule');
const { execute } = require('../src/modules/booking/services/adminBookingRulesService');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const podA = '11111111-1111-4111-8111-111111111111';
const podB = '22222222-2222-4222-8222-222222222222';
const actor = { role:'ADMIN', userId:'10000000-0000-4000-8000-000000000001', displayName:'Fixture admin' };
const principal = { ...actor, userType:'STAFF', id:actor.userId };
const customer = '20000000-0000-4000-8000-000000000001';
const date = '2091-04-14';
const change = (expectedVersion, changes, extra = {}) => ({
  id:randomUUID(), change:randomUUID(), type:'PUBLISH', expectedVersion, changes, ...extra,
});

async function initialize(db) {
  for (const file of [
    'tests/fixtures/bookingBaseline.v1.schema.sql', 'tests/fixtures/bookingBaseline.v1.seed.sql',
    'migrations/20261222_01_booking_rules_foundation.sql', 'migrations/20261222_02_booking_configuration_revisions.sql',
    'migrations/20261223_03_booking_decision.sql',
  ]) await db.query(read(file));
  await db.query(`
    CREATE TABLE group_booking_workflows(booking_id uuid PRIMARY KEY,single_deadline boolean,
      invitation_expires_at timestamptz,confirmation_expires_at timestamptz,original_total numeric);
    CREATE TABLE group_booking_participant_terms(id uuid);
    CREATE TABLE group_booking_round_authorizations(id uuid);
    CREATE TABLE group_booking_round_two_requests(id uuid);
    CREATE ROLE fitpod_shared_runtime NOLOGIN;
    CREATE ROLE fitpod_booking_v4 NOLOGIN;
    CREATE ROLE fitpod_booking_publisher NOLOGIN;
    CREATE TABLE pod_booking_configurations(pod_id uuid PRIMARY KEY REFERENCES pods(id),
      configuration jsonb NOT NULL, configuration_version bigint NOT NULL DEFAULT 1,
      source_revision bigint, updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
    GRANT UPDATE(configuration, configuration_version, updated_at) ON pod_booking_configurations TO fitpod_shared_runtime;
    GRANT INSERT(event_type) ON booking_configuration_revisions TO fitpod_booking_publisher;
    INSERT INTO pods(id,name,status) VALUES ('${podA}','A','AVAILABLE'),('${podB}','B','AVAILABLE');
    ALTER TABLE booking_configuration_revisions DISABLE TRIGGER booking_publication_disabled;
    ALTER TABLE booking_pricing_rules ADD COLUMN pod_id uuid REFERENCES pods(id);
    INSERT INTO booking_pricing_rules(rule_name,price_per_hour,is_default,applicable_days,pod_id)
    SELECT name, CASE WHEN id='${podA}' THEN 1400 ELSE 1800 END,true,ARRAY[0,1,2,3,4,5,6]::smallint[],id FROM pods;
  `);
  await db.query(`INSERT INTO booking_configuration_revisions(id,change_id,revision_number,event_type,recorded_at,activates_at,changes)
    VALUES ($1,$2,1,'BASELINE',$3,$3,$4)`,[base.id,base.change,base.recorded,base.changes]);
  await db.query(`INSERT INTO pod_booking_configurations(pod_id,configuration)
    SELECT id,$1::jsonb || jsonb_build_object('changeoverDurationMinutes',CASE WHEN id=$2 THEN 20 ELSE 15 END) FROM pods`,
  [{ ...base.changes, timezone:'Asia/Colombo' },podA]);
  await db.query(read('migrations/20261223_04_booking_writer.sql'));
  await db.query(`CREATE OR REPLACE FUNCTION booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
    GRANT EXECUTE ON FUNCTION public.issue_booking(uuid,uuid,text,timestamptz,timestamptz,numeric,bigint,integer,integer,integer)
      TO fitpod_booking_v4`);
  await db.query(read('database/migrations/20261227_scope_booking_configuration_revisions.sql'));
}

test('scoped migration, restricted writer, publication and customer/staff schedules share one revision sequence',
  { skip: !pgBin, timeout: 120000 }, async t => {
    const cleanup = [];
    t.after(async () => {
      for (const action of cleanup.reverse()) await action();
    });
    const db = await startFixtureDatabase({ after: action => cleanup.push(action) },{ initialize });
    const client = await db.connect();
    cleanup.push(() => client.release());
    const filename = require.resolve('../src/modules/booking/services/bookingConfigurationPublication');
    const localRequire = createRequire(filename);
    const fixture = {};
    compileFunction(readFileSync(filename,'utf8'),['module','require'])(fixture,
      name => name === '../config/bookingRulesPolicy' ? { publicationEnabled:true } : localRequire(name));
    const { publish, preview } = fixture.exports;
    // The production repository receives only the disposable executor.
    process.env.DATABASE_URL = 'postgres://127.0.0.1:1/scoped_fixture_unused';
    const bookings = require('../src/modules/booking/repositories/bookingRepository');
    const { getBookingAvailability, getCustomerOptions } = require('../src/modules/booking/services/bookingService');
    const repository = {
      getAvailabilitySnapshot: input => bookings.getAvailabilitySnapshot(input,db),
      getDatedDurations: (day,_executor,includeOptions,podId) => bookings.getDatedDurations(day,db,includeOptions,podId),
    };
    const send = command => publish(client,command,actor);
    const issue = (podId, version, buffer) => client.query(`SELECT id, configuration_revision FROM
      public.issue_booking($1,$2,'SOLO',$3,$4,100,$5,$6,60,5)`,
    [customer,podId,date + ' 10:00+05:30',date + ' 11:00+05:30',version,buffer]);

    await assert.rejects(client.query('UPDATE pod_booking_configurations SET configuration_version=2'), {code:'42501'});
    await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
    let issued;
    try {
      await assert.rejects(issue(podB,'1',20), {code:'23514'});
      issued = (await issue(podB,'1',15)).rows[0];
    } finally {
      await client.query('RESET SESSION AUTHORIZATION');
    }
    const closure = { exceptions:{ [date]:{ period:null, reason:'Fixture closure' } } };
    const originalSnapshot = (await client.query('SELECT * FROM bookings WHERE id=$1',[issued.id])).rows[0];
    const payment = (await client.query(`INSERT INTO payments
      (customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
      VALUES ($1,$2,'BOOKING',100,'WALLET','scoped-fixture-payment','FAILED') RETURNING *`,[customer,issued.id])).rows[0];
    assert.equal((await preview(client,change('1',closure,{podId:podB}))).issues[0].code,'PROTECTED_OCCUPANCY');
    await assert.rejects(send(change('1',closure,{podId:podB})), {code:'BOOKING_CONFLICT'});
    const scheduled = change('1',closure,{ podId:podA, effectiveDate:date });
    assert.deepEqual((await preview(client,scheduled)).issues,[]);
    assert.deepEqual(await send(scheduled),{version:'2',replay:false});
    assert.equal((await send(scheduled)).replay,true);
    assert.equal((await schedule(client,'2091-04-13',true,podA)).scheduleException,null);
    assert.equal((await schedule(client,date,true,podA)).scheduleException.is_closed,true);
    assert.equal((await schedule(client,date,true,podB)).scheduleException,null);
    assert.equal((await calendarSchedule(client,podA))(date).scheduleException.is_closed,true);
    const closed = await getBookingAvailability({date,podId:podA,durationId:duration},{repository});
    const open = await getBookingAvailability({date,podId:podB,durationId:duration},{repository});
    assert.deepEqual(closed.slots,[]);
    assert.ok(open.slots.length > 0);
    assert.equal(open.slots[0].price,1800);
    for (const slots of [closed,open]) {
      const choices = await getCustomerOptions({date,podId:slots.podId,repository});
      assert.equal(choices.options.selectionKey,slots.selectionKey);
    }
    assert.notEqual(closed.selectionKey,open.selectionKey);
    assert.equal((await execute(db,'scheduled',{scope:podA,page:1,limit:8},principal)).items[0].podId,podA);
    assert.equal((await execute(db,'scheduled',{scope:'global',page:1,limit:8},principal)).total,0);
    const cancel = change('2',{}, { type:'CANCEL', podId:podA, change:scheduled.change, previous:scheduled.id });
    await assert.rejects(send({...cancel,podId:podB}),{code:'CHANGE_NOT_EDITABLE'});
    assert.equal((await send(cancel)).version,'3');
    assert.equal((await schedule(client,date,true,podA)).scheduleException,null);
    await assert.rejects(send(change('2',closure,{podId:podA})),{code:'STALE_REVISION'});
    assert.equal((await send(change('3',closure,{podId:podA}))).version,'4');
    assert.equal((await schedule(client,date,true,podA)).scheduleException.is_closed,true);
    await send(change('4',{exceptions:{[date]:{period:['08:00','24:00'],reason:'Reopened'}}},{podId:podA}));
    assert.deepEqual((await schedule(client,date,true,podA)).scheduleException,
      { is_closed:false, reason:'Reopened',open_time:'08:00',close_time:'24:00' });
    await send(change('5',{availabilityIntervalMinutes:30}));
    for (const podId of [podA,podB]) {
      const snapshot = await schedule(client,date,true,podId);
      assert.equal(snapshot.settings.availability_interval_minutes,30);
      assert.equal(snapshot.decision.version,'6');
    }
    assert.equal((await execute(db,'history',{scope:podA,page:1,limit:8},principal)).total,4);
    assert.deepEqual((await client.query('SELECT * FROM bookings WHERE id=$1',[issued.id])).rows[0],originalSnapshot);
    assert.deepEqual((await client.query('SELECT * FROM payments WHERE id=$1',[payment.id])).rows[0],payment);
  });
