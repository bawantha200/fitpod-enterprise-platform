'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { readiness } = require('../../src/modules/booking/repositories/bookingReadiness');
const policy = require('../../src/modules/booking/config/bookingRulesPolicy');
const { timeline, localDate } = require('../../src/modules/booking/services/bookingConfigurationResolver');

const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8').replaceAll('\r\n', '\n');
const digest = value => createHash('sha256').update(value).digest('hex');
function migrations() {
  const manifest = { ...require('../../database/checks/booking_rules_sha256.json'),
    ...require('../../database/checks/booking_enforcement_sha256.json') };
  assert.equal(Object.keys(manifest).length, 5);
  return Object.entries(manifest).map(([name, hash], i) => {
    assert.match(name, new RegExp('^2026122[23]_0' + (i + 1) + '_booking_[a-z_]+[.]sql$'));
    const sql = read('migrations/' + name);
    assert.equal(digest(sql), hash, name);
    return sql;
  });
}

const group = ['group_booking_workflows', 'booking_participants', 'group_booking_participant_terms',
  'group_booking_round_authorizations', 'group_booking_round_two_requests'];
const tables = [...group, 'group_booking_events', 'group_booking_eligibility_limits', 'booking_payment_refunds',
  'booking_settings', 'booking_durations', 'operating_hours', 'cleaning_windows', 'booking_schedule_exceptions',
  'booking_pricing_rules', 'bookings', 'booking_price_breakdowns', 'booking_passcodes', 'pods', 'payments',
  'wallets', 'wallet_transactions', 'customer_profiles', 'users', 'customer_friend_requests'];
const additions = {
  bookings: ['occupied_until','paid_cancellation_window_minutes_snapshot','configuration_revision','configuration_decided_at'],
  booking_settings: ['configuration_version','max_advance_booking_days','paid_cancellation_window_minutes'],
};

// Hash the original projection inside PostgreSQL. Never transfer credentials, passcodes or ledger rows.
async function inventory(c, capture) {
  const result = {};
  for (const table of tables) {
    const {rows:[row]} = await c.query(`SELECT count(*) AS n,
      encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h COLLATE "C"),''),'UTF8')),'hex') AS hash
      FROM (SELECT encode(sha256(convert_to((to_jsonb(r)-$1::text[])::text,'UTF8')),'hex') h
      FROM public.${table} r) d`, [additions[table] || []]);
    result[table] = row;
  }
  if (capture) capture(result);
  return digest(JSON.stringify(result));
}

function clock(value) {
  assert.match(value, /^\d\d:\d\d:00$/, 'Sub-minute schedule needs reconciliation');
  return value.slice(0,5);
}

// Build a candidate for review only. Never backdate or infer an old booking's issued terms.
async function baselineChanges(c, sharedMinutes) {
  const {rows:[s]} = await c.query('SELECT * FROM public.booking_settings WHERE id=1');
  assert.equal(s.timezone, policy.timezone);
  assert.ok(s.group_booking_expiry_minutes >= 5 && s.group_booking_expiry_minutes <= 30);
  const changes = {
    availabilityIntervalMinutes:s.availability_interval_minutes, changeoverDurationMinutes:s.changeover_duration_minutes,
    soloHoldMinutes:s.hold_duration_minutes, groupSharedDeadlineMinutes:sharedMinutes,
    paidCancellationWindowMinutes:60, maxAdvanceBookingDays:null, durations:{}, cleaning:{}, exceptions:{},
    hours:Object.fromEntries(Array.from({length:7}, (_,i)=>[i,[]])),
  };
  for (const r of (await c.query('SELECT * FROM public.booking_durations ORDER BY id')).rows)
    changes.durations[r.id] = {minutes:r.duration_minutes,active:r.is_active,order:r.sort_order};
  for (const r of (await c.query('SELECT * FROM public.operating_hours WHERE is_active ORDER BY weekday,open_time')).rows)
    changes.hours[r.weekday].push([clock(r.open_time),clock(r.close_time)]);
  for (const r of (await c.query('SELECT * FROM public.cleaning_windows ORDER BY id')).rows)
    changes.cleaning[r.id] = {weekday:r.weekday,period:[clock(r.start_time),clock(r.end_time)],active:r.is_active};
  for (const r of (await c.query('SELECT *,exception_date::text AS day FROM public.booking_schedule_exceptions ORDER BY exception_date')).rows)
    changes.exceptions[r.day] = {period:r.is_closed ? null : [clock(r.open_time),clock(r.close_time)],reason:r.reason ?? ''};
  const at = (await c.query(`SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at_utc`)).rows[0].at_utc;
  const row = {id:randomUUID(),change:randomUUID(),version:'1',schema:1,type:'BASELINE',recorded:at,activation:at,changes};
  assert.deepEqual(timeline([row], {at,version:'1'}).resolve(localDate(at)),changes);
  return changes;
}

async function candidate(c, sharedMinutes) {
  return digest(JSON.stringify(await baselineChanges(c, sharedMinutes)));
}

async function additive(c) {
  const {rows:[state]} = await c.query(`SELECT public.booking_version_required() AS enabled,
    (SELECT count(*) FROM public.booking_configuration_revisions) revisions,
    EXISTS(SELECT FROM public.bookings WHERE occupied_until IS NOT NULL OR configuration_revision IS NOT NULL
      OR configuration_decided_at IS NOT NULL OR paid_cancellation_window_minutes_snapshot IS NOT NULL) changed,
    configuration_version, paid_cancellation_window_minutes, max_advance_booking_days FROM public.booking_settings WHERE id=1`);
  assert.deepEqual(state,{enabled:false,revisions:'0',changed:false,configuration_version:'1',
    paid_cancellation_window_minutes:60,max_advance_booking_days:null});
  const {rows} = await c.query(`SELECT r.relname,t.tgname,p.proname FROM pg_trigger t
    JOIN pg_class r ON r.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE r.relnamespace='public'::regnamespace AND p.pronamespace=r.relnamespace
    AND t.tgenabled='O' AND NOT t.tgisinternal`);
  const expect = (table, fn, ...names) => {
    for (const name of names) assert.ok(rows.some(r=>r.relname===table && r.proname===fn && r.tgname===name),name);
  };
  expect('booking_configuration_revisions','reject_booking_revision_write','booking_publication_disabled','immutable_booking_revisions');
  expect('bookings','guard_booking_commitments','guard_booking_commitments');
  expect('bookings','keep_booking_decision','booking_decision_guard','booking_delete_guard','booking_truncate_guard');
  expect('bookings','check_shared_commitment','booking_shared_commitment');
  expect('booking_passcodes','keep_booking_confirmation','booking_confirmation_guard','booking_confirmation_retention');
  for (const table of group) expect(table,'protect_group_commitment','guard_group_commitment','guard_group_truncate');
  const writer = await c.query(`SELECT 1 FROM pg_proc p WHERE oid=to_regprocedure(
    'public.issue_booking(uuid,uuid,text,timestamptz,timestamptz,numeric,bigint,integer,integer,integer)')
    AND prosecdef AND proconfig @> ARRAY['search_path=pg_catalog']
    AND NOT EXISTS (SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a
      WHERE a.grantee=0 AND a.privilege_type='EXECUTE')`);
  assert.equal(writer.rowCount,1,'Unexpected writer security');
  // Inspect a prospective runtime login without impersonation or grants.
  const runtime = await c.query(`SELECT rolcanlogin AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND NOT has_database_privilege(r.oid,current_database(),'CREATE')
    AND NOT has_schema_privilege(r.oid,'public','CREATE')
    AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid)
    AND NOT has_table_privilege(r.oid,'public.bookings','INSERT,TRUNCATE,DELETE')
    AND NOT has_any_column_privilege(r.oid,'public.bookings','INSERT')
    AND NOT has_table_privilege(r.oid,'public.booking_configuration_revisions','INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_any_column_privilege(r.oid,'public.booking_configuration_revisions','INSERT,UPDATE')
    AND NOT has_column_privilege(r.oid,'public.booking_passcodes','created_at','UPDATE')
    AND NOT has_column_privilege(r.oid,'public.bookings','configuration_revision','UPDATE')
    AND NOT has_column_privilege(r.oid,'public.bookings','occupied_until','UPDATE')
    AND NOT has_column_privilege(r.oid,'public.bookings','configuration_decided_at','UPDATE')
    AND NOT has_column_privilege(r.oid,'public.bookings','paid_cancellation_window_minutes_snapshot','UPDATE')
    AND has_function_privilege(r.oid,p.oid,'EXECUTE') AND p.proowner<>r.oid AS restricted
    FROM pg_roles r JOIN pg_proc p ON p.oid=to_regprocedure(
      'public.issue_booking(uuid,uuid,text,timestamptz,timestamptz,numeric,bigint,integer,integer,integer)')
    WHERE r.rolname='fitpod_booking_v4'`);
  if (runtime.rowCount) assert.equal(runtime.rows[0].restricted,true,'Runtime ACL unsafe or incomplete');
  return runtime.rowCount ? 'catalog-only' : 'not-provisioned';
}

async function inspect(c, stage, minutes) {
  assert.equal(policy.publicationEnabled,false);
  assert.equal((await c.query('SHOW transaction_read_only')).rows[0].transaction_read_only,'on');
  await c.query("SET LOCAL search_path TO pg_catalog, public, pg_temp");
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  await c.query("SET LOCAL DateStyle TO 'ISO, YMD'");
  assert.equal(await readiness(c),stage);
  let runtime = 'not-assessed';
  if (stage==='additive') runtime = await additive(c);
  else {
    assert.equal(stage,'legacy');
    for (const [table, columns] of Object.entries(additions)) {
      const partial=await c.query(`SELECT FROM pg_attribute WHERE attrelid=$1::regclass AND attname=ANY($2::name[]) AND NOT attisdropped`,
        ['public.'+table,columns]);
      assert.equal(partial.rowCount,0,'Partial migration');
    }
  }
  const schema = await require('../../src/modules/booking/config/groupBookingRuntime').inspectGroupBookingSchema(c);
  assert.deepEqual(schema.missing, [], 'Missing workflow constraints or columns');
  const refunds = await require('../../src/modules/booking/config/paidBookingCancellationRuntime')
    .preparePaidBookingCancellationRuntime({connect:async()=>({query:c.query.bind(c),release() {}})}, {});
  assert.ok(refunds.schemaReady,'Refund or wallet CREDIT prerequisites missing');
  const {rows:[a12]} = await c.query(read('database/checks/booking_rules_preflight.sql'));
  assert.ok(a12);
  const {rows:[risks]} = await c.query(`SELECT
    count(*) FILTER (WHERE b.status='PENDING') pending,
    count(*) FILTER (WHERE b.status IN ('CONFIRMED','COMPLETED')) issued_history,
    count(*) FILTER (WHERE b.status='PENDING' AND b.hold_expires_at<=now()) stale_holds,
    count(*) FILTER (WHERE b.status='PENDING' AND w.single_deadline AND
      w.confirmation_expires_at IS DISTINCT FROM b.hold_expires_at) mismatched_hold,
    count(*) FILTER (WHERE b.status='PENDING' AND b.booking_type='SHARED' AND w.booking_id IS NULL) missing_workflow
    FROM public.bookings b LEFT JOIN public.group_booking_workflows w ON b.id=w.booking_id WHERE b.deleted_at IS NULL`);
  const blockers = Object.entries({ ...risks, unsupported:a12.unsupported_durations, pending_verifications:a12.pending_verifications,
    missing_paid_anchor:a12.missing_paid_anchor, unequal_shared:a12.unequal_shared }).filter(([,n])=>Number(n)>0).map(([k])=>k);
  const fingerprint = await inventory(c);
  // Only the reviewed qualification cohort after its one unpaid SOLO expiry.
  // Any change to the original projections requires a new reconciliation.
  const reviewed = fingerprint === '94231b4e289fbee7d1e1e1425638d20ea7134b877f18e9c1b3e950e032d31195'
    && Number(risks.issued_history) === 18 && Number(a12.confirmed) === 0
    && Number(a12.pending_verifications) === 13;
  const additiveBlockers = reviewed
    ? blockers.filter(k => k !== 'issued_history' && k !== 'pending_verifications')
    : blockers;
  // Elapsed access and elapsed occupancy are separate facts. A current setting
  // cannot establish an earlier issued buffer, even for a completed session.
  let retirement;
  if (stage === 'additive') {
    [retirement] = (await c.query(`WITH completed AS (
      SELECT b.occupied_until, b.end_time <= now() AND EXISTS (
        SELECT FROM public.booking_passcodes p WHERE p.booking_id=b.id
        GROUP BY p.booking_id HAVING bool_and(p.valid_until IS NOT NULL AND p.valid_until <= now())
      ) AS elapsed_access
      FROM public.bookings b WHERE b.deleted_at IS NULL AND b.status='COMPLETED'
    ) SELECT count(*) AS total, count(*) FILTER (WHERE elapsed_access) AS elapsed_access,
      count(*) FILTER (WHERE occupied_until IS NULL) AS unknown_occupancy,
      count(*) FILTER (WHERE elapsed_access AND occupied_until <= now()) AS retired
      FROM completed`)).rows;
  }
  return {runtime,a12,risks,blockers,additiveBlockers,retirement,inventory:fingerprint,baseline:await candidate(c,minutes)};
}

async function requireObserver(c, branch, database, role) {
  const proof = await c.query(`SELECT 1 FROM pg_roles r
    WHERE current_setting('neon.branch_id',true)=$1 AND current_database()=$2
      AND current_user=session_user AND r.rolname=session_user AND r.rolname=$3
      AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
      AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid)
      AND NOT has_database_privilege(current_database(),'CREATE')
      AND NOT has_schema_privilege('public','CREATE')
      AND NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
        AND relkind IN ('r','p','v','f') AND (relowner=r.oid OR relrowsecurity OR
          has_table_privilege(oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
          OR has_any_column_privilege(oid,'UPDATE,INSERT,REFERENCES')))
      AND NOT EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
        AND proname='issue_booking' AND has_function_privilege(oid,'EXECUTE'))
      AND NOT EXISTS(SELECT FROM pg_namespace WHERE nspname ~ '^group_(booking|rounds|wallet)_test_')
      AND NOT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database()
        AND pid<>pg_backend_pid() AND (backend_type='client backend' OR backend_type IS NULL))
      AND NOT EXISTS(SELECT FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND pid IS DISTINCT FROM pg_backend_pid())`,[branch,database,role]);
  assert.equal(proof.rowCount,1,'Identity, grants or isolation gate failed');
}

module.exports = { migrations, inspect, read, baselineChanges, requireObserver, inventory, inventoryTables: Object.freeze(tables) };
