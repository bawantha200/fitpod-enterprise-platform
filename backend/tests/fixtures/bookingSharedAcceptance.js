'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { baselineChanges, inventory, migrations, read } = require('./bookingMigrationEvidence');
const { retirementSQL, seed } = require('./bookingQualificationInstall');
const { issuerCorrection } = require('./bookingProductionRemediation');
const { sandboxDispositionSQL } = require('./bookingSandboxDisposition');

const branch = 'br-green-sunset-ao1gag58';
const activation = '2026-12-24T12:30:00.000000Z';
const target = `current_database()='fitpod_db' AND current_setting('neon.branch_id',true)='${branch}'`;
const inventoryDigest = 'b548795a1a5c5d6935bf27f6e762b8e37eb2ac49eaae0160b9c0db14b334a506';
const baseline = '59ef1f35d77da89fe1b032e52abbac782b8ccb9270af209df203c19a896b510f';
const retirement = '14bd19e55c4bdf8d0b47bae4a3c3888030201e4c780dda4ccfa1db632948c275';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function prepare(c, snapshot) {
  const { rows: [proof] } = await c.query(`SELECT ${target} AND session_user='neondb_owner'
    AND current_user=session_user AND NOT public.booking_version_required()
    AND NOT EXISTS (SELECT FROM public.booking_configuration_revisions) AS safe`);
  assert.equal(proof.safe,true);
  assert.equal(await inventory(c),inventoryDigest);
  const changes = await baselineChanges(c,5);
  assert.equal(hash(changes),baseline);
  const eligibility = read('tests/fixtures/bookingRetirement.sql');
  const legacy = eligibility.replace(
    /  AND b.configuration_revision IS NULL AND b.configuration_decided_at IS NULL\n  AND b.occupied_until IS NULL AND b.paid_cancellation_window_minutes_snapshot IS NULL\n/,
    ''
  ).replace('to_jsonb(b),',`to_jsonb(b)-ARRAY['configuration_revision','configuration_decided_at',
    'occupied_until','paid_cancellation_window_minutes_snapshot']::text[],`);
  assert.equal(hash((await c.query(legacy)).rows),retirement);
  const { rows: candidates } = await c.query(eligibility);
  assert.deepEqual(candidates.map(row => row.id),snapshot.eligible.map(row => row.id));
  assert.equal(candidates.length,18);
  const paymentSQL = sandboxDispositionSQL(snapshot);
  const payments = await c.query(paymentSQL.split('$disposition$')[1]);
  assert.equal(payments.rowCount,13);
  assert(payments.rows.every(row => row.cleared === true));
  return { data:{ activation, changes, retirement:candidates.map(row => row.fingerprint) }, paymentSQL };
}

// Requires an already drained, fenced, owner-controlled transaction. Keep both
// gates closed until the dedicated login can prove versioned readiness.
async function install(c,snapshot) {
  const {rows:[fence]}=await c.query(`SELECT NOT datallowconn
    AND current_setting('transaction_read_only')='off' AS closed
    FROM pg_database WHERE datname=current_database()`);
  assert.equal(fence.closed,true);
  await c.query('LOCK TABLE public.booking_settings,public.booking_configuration_revisions IN ACCESS EXCLUSIVE MODE');
  const {data,paymentSQL}=await prepare(c,snapshot);
  const writer=issuerCorrection(), {rows:[existing]}=await c.query(
    "SELECT prosrc FROM pg_proc WHERE oid='public.issue_booking'::regproc");
  assert.equal(existing.prosrc,writer.sql.split('$$')[1]);
  const {rows:[clock]}=await c.query(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp`);
  data.activation=clock.stamp;
  await seed(c,data,target);
  await c.query(retirementSQL(data,migrations()[3],target));
  await c.query(paymentSQL);
  await c.query(`GRANT EXECUTE ON FUNCTION public.m026_retired_ids() TO fitpod_shared_runtime,fitpod_booking_publisher;
    GRANT EXECUTE ON FUNCTION public.m026_sandbox_payment_disposition() TO fitpod_shared_runtime,fitpod_booking_publisher;
    CREATE OR REPLACE FUNCTION public.booking_version_required() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'`);
  assert.equal(await inventory(c),inventoryDigest);
  return data.activation;
}

async function enablePublication(c, stamp) {
  const {rows:[state]}=await c.query(`SELECT ${target} AND current_user=session_user
    AND session_user='neondb_owner' AND public.booking_version_required()
    AND NOT (SELECT datallowconn FROM pg_database WHERE datname=current_database())
    AND (SELECT count(*) FROM public.booking_configuration_revisions
      WHERE event_type='BASELINE' AND activates_at=$1::timestamptz)=1 AS safe`,[stamp]);
  assert.equal(state.safe,true);
  await c.query(`LOCK TABLE public.booking_settings,public.booking_configuration_revisions IN ACCESS EXCLUSIVE MODE;
    CREATE FUNCTION public.m026_acceptance_publication_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $guard$
    BEGIN
      IF (${target} AND session_user='fitpod_booking_publisher'
          AND public.booking_version_required()
          AND NEW.event_type IN ('PUBLISH','REPLACE','CANCEL')
          AND NEW.revision_number=(SELECT configuration_version+1 FROM public.booking_settings WHERE id=1)
          AND EXISTS (SELECT FROM public.users u JOIN public.staff_profiles s ON s.user_id=u.id
            JOIN public.roles r ON r.id=s.role_id WHERE u.id=NEW.created_by AND u.deleted_at IS NULL
              AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND r.name='ADMIN')) IS NOT TRUE
        THEN RAISE EXCEPTION 'Booking publication denied' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END $guard$;
    REVOKE ALL ON FUNCTION public.m026_acceptance_publication_guard() FROM PUBLIC;
    DROP TRIGGER booking_publication_disabled ON public.booking_configuration_revisions;
    CREATE TRIGGER booking_publication_disabled BEFORE INSERT ON public.booking_configuration_revisions
      FOR EACH ROW EXECUTE FUNCTION public.m026_acceptance_publication_guard();
    GRANT INSERT(id,change_id,revision_number,event_type,previous_revision_id,recorded_at,
      activates_at,changes,created_by,actor_display_name) ON public.booking_configuration_revisions TO fitpod_booking_publisher;
    GRANT UPDATE(configuration_version) ON public.booking_settings TO fitpod_booking_publisher`);
}

module.exports = { activation, prepare, install, enablePublication };
