'use strict';

// Operator library only. No network setup, credentials, HTTP handler or autostart.
// Caller must enforce the approved window, maintenance isolation and bound TLS.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { isolate, requireBoundTls } = require('./bookingNeonTransport');
const { migrations, inspect, read, inventory, inventoryTables } = require('./bookingMigrationEvidence');
const { lockedTimeline } = require('../../src/modules/booking/repositories/bookingConfigurationRepository');
const sha = value => createHash('sha256').update(value).digest('hex');
const reviewHash = '3b497480e9a5c075119a814ad18094f7c8e437a43f8bdf3190ea3b1e72ee00b8';
const endpoint = 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech';
const target = "current_database()='fitpod_db' AND current_setting('neon.branch_id',true)='br-dark-waterfall-aos7ndjd'";
const revisions = 'public.booking_configuration_revisions';

function proposal(bytes) {
  assert.equal(sha(bytes), reviewHash, 'Unreviewed file or activation time');
  const data = JSON.parse(bytes);
  assert.equal(sha(JSON.stringify(data.changes)),data.baseline);
  assert.equal(new Set(data.retirement).size,18);
  for (const h of data.retirement) assert.match(h,/^[0-9a-f]{64}$/);
  return data;
}

// Install only the synthetic cohort definition. Do not set booking_version_required.
// Use an owner-only body and re-evaluate evidence for every snapshot, including
// newly arrived refunds. No booking status, end time or entitlement is synthesized.
function retirementSQL(data, writer, scope = target) {
  const cut = data.activation;
  const eligible = read('tests/fixtures/bookingRetirement.sql').trim();
  const hashes = data.retirement.map(h => "'"+h+"'").join(',');
  const start = writer.indexOf('CREATE FUNCTION public.issue_booking(');
  const end = writer.indexOf('REVOKE ALL ON FUNCTION public.issue_booking',start);
  assert(start>=0 && end>start);
  const clause = 'WHERE b.pod_id=pod AND b.deleted_at IS NULL';
  const original = writer.slice(start,end);
  assert.equal(original.split(clause).length,2);
  const updated = original.replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION')
    // This inherited schema defaults to ACTIVE, which its own status check rejects.
    .replace('INSERT INTO public.bookings(customer_id', 'INSERT INTO public.bookings(status,customer_id')
    .replace('VALUES(customer,pod,kind', "VALUES('PENDING',customer,pod,kind")
    .replace(clause,clause+" AND NOT (b.status='COMPLETED' AND EXISTS (SELECT FROM public.m026_retired_ids() r(id) WHERE r.id=b.id))");
  return `CREATE FUNCTION public.m026_retired_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' SET datestyle='ISO, YMD' AS $policy$
      SELECT id FROM (${eligible}) cohort
      WHERE ${scope} AND now() >= '${cut}'::timestamptz
        AND fingerprint IN (${hashes})
        AND EXISTS (SELECT FROM public.booking_configuration_revisions
          WHERE revision_number=1 AND event_type='BASELINE' AND activates_at='${cut}'::timestamptz)
    $policy$;
    REVOKE ALL ON FUNCTION public.m026_retired_ids() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.m026_retired_ids() TO fitpod_booking_v4;
    ${updated}`;
}

// Under ACCESS EXCLUSIVE, narrow the statement guard to this transaction and
// one constrained revision. Never disable a trigger or expose the exception at commit.
async function seed(c,data, scope = target) {
  const {rows:[guard]} = await c.query(`SELECT pg_get_functiondef(t.tgfoid) AS definition,
    pg_backend_pid() AS pid, pg_current_xact_id()::text AS xid
    FROM pg_trigger t WHERE tgrelid='public.booking_configuration_revisions'::regclass
    AND tgname='booking_publication_disabled' AND tgenabled='O' AND tgtype=6
    AND tgfoid='public.reject_booking_revision_write()'::regprocedure`);
  assert(guard && Number.isInteger(guard.pid) && /^\d+$/.test(guard.xid));
  const stamp=data.activation;
  const json=JSON.stringify(data.changes).replaceAll("'","''");
  await c.query(`ALTER TABLE ${revisions} ADD CONSTRAINT m026_single_seed CHECK
    (revision_number=1 AND event_type='BASELINE' AND schema_version=1
      AND recorded_at='${stamp}'::timestamptz AND activates_at=recorded_at
      AND changes='${json}'::jsonb AND reason IS NULL);
    CREATE OR REPLACE FUNCTION public.reject_booking_revision_write() RETURNS trigger LANGUAGE plpgsql AS $gate$
    BEGIN
      IF (TG_OP='INSERT' AND TG_RELID='public.booking_configuration_revisions'::regclass
        AND ${scope} AND session_user='neondb_owner' AND current_user=session_user
        AND pg_backend_pid()=${guard.pid} AND pg_current_xact_id()::text='${guard.xid}'
        AND NOT EXISTS (SELECT FROM public.booking_configuration_revisions)) IS NOT TRUE THEN
        RAISE EXCEPTION 'Publication denied' USING ERRCODE='42501';
      END IF;
      RETURN NULL;
    END $gate$`);
  const insert=await c.query(`INSERT INTO ${revisions}
    (change_id,revision_number,event_type,recorded_at,activates_at,changes)
    VALUES(gen_random_uuid(),1,'BASELINE',$1,$1,$2)`,[stamp,data.changes]);
  assert.equal(insert.rowCount,1);
  await c.query(guard.definition);
  await c.query(`ALTER TABLE ${revisions} DROP CONSTRAINT m026_single_seed`);
  await c.query('SAVEPOINT publication_check');
  await assert.rejects(c.query(`INSERT INTO ${revisions} DEFAULT VALUES`),{code:'42501'});
  await c.query('ROLLBACK TO publication_check');
}

// The maintenance operator must independently authenticate the reviewer and pin
// the receipt hash out of band. No approval is inferred from the owner's request.
async function install(c, bytes, receipt) {
  const data=proposal(bytes);
  const authenticatedReceiptHash = readFileSync(join(process.env.LOCALAPPDATA, 'FitPod',
    'm026-083a', 'independently-verified-receipt.sha256'),'utf8').trim();
  assert(Buffer.isBuffer(receipt) && sha(receipt)===authenticatedReceiptHash,'Independent review required');
  const review=JSON.parse(receipt);
  assert(review.reviewer?.trim() && review.reviewer!==review.operator && review.operator==='neondb_owner'
    && review.decision==='APPROVE' && review.fileSHA256===reviewHash
    && review.activation===data.activation && review.branch===data.branch);
  return execute(c,data);
}

// Owner authorization is single-use and bound to this synthetic data snapshot.
// The pinned original file supplies the source values, never a fabricated receipt.
async function installSyntheticNow(c, bytes) {
  const data=proposal(bytes);
  assert.equal(data.branch,'br-dark-waterfall-aos7ndjd');
  assert.equal(data.database,'fitpod_db');
  assert.equal(data.inventory,'94231b4e289fbee7d1e1e1425638d20ea7134b877f18e9c1b3e950e032d31195');
  assert.equal(data.baseline,'59ef1f35d77da89fe1b032e52abbac782b8ccb9270af209df203c19a896b510f');
  assert.equal(process.env.M026_SYNTHETIC_OWNER_NOW,data.branch);
  return execute(c,{...data,activation:null});
}

async function execute(c,data) {
  assert.equal(c.connectionParameters.host,endpoint);
  assert.equal(c.connectionParameters.database,data.database);
  assert.equal(c.connectionParameters.user,'neondb_owner');
  assert.equal(Number(c.connectionParameters.port),5432);
  assert(c.enableChannelBinding && c.ssl && c.ssl.rejectUnauthorized!==false);
  const files=migrations();
  const verifyTLS=requireBoundTls(c);
  isolate(c.connection.stream);
  try {
    await c.connect();
    verifyTLS();
    const {rows:[identity]}=await c.query(`SELECT ${target} AS ok`);
    assert.equal(identity.ok,true);
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const state=await inspect(c,'additive',5);
    assert.equal(state.inventory,data.inventory);
    assert.equal(state.baseline,data.baseline);
    assert.equal(state.runtime,'catalog-only');
    assert.deepEqual(state.additiveBlockers,[]);
    await c.query('ROLLBACK');
    await bootstrap(c,data,files);
  } finally { await c.end(); }
}

async function bootstrap(c,data,files) {
  await c.query('BEGIN READ WRITE');
  try {
    await c.query(`SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='30s';
      SET LOCAL idle_in_transaction_session_timeout='30s'; SET LOCAL standard_conforming_strings=on;
      SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'`);
    const verify=async()=> {
      const {rows:[row]}=await c.query(`SELECT ${target} AND current_user=session_user
        AND session_user='neondb_owner' AND NOT public.booking_version_required()
        AND NOT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database()
          AND pid<>pg_backend_pid() AND (backend_type IS NULL OR backend_type='client backend')) AS safe,
        extract(epoch FROM ($1::timestamptz-clock_timestamp()))::float8 AS remaining`,[data.activation]);
      assert.equal(row.safe,true);
      return row.remaining;
    };
    const immediate=data.activation===null;
    const seconds=await verify();
    if (!immediate) assert(seconds>0 && seconds<=60,'Outside approved baseline preparation minute');
    await c.query(`LOCK TABLE ${revisions} IN ACCESS EXCLUSIVE MODE`);
    await c.query('LOCK TABLE '+inventoryTables.map(t=>'public.'+t).join(',')+' IN SHARE MODE');
    assert.equal(await inventory(c),data.inventory);
    const cohort=await c.query(read('tests/fixtures/bookingRetirement.sql'));
    assert.deepEqual(cohort.rows.map(r=>r.fingerprint),data.retirement);
    const writerBody=files[3].split('CREATE FUNCTION public.issue_booking(')[1].split('$$')[1];
    const {rows:[writer]}=await c.query("SELECT prosrc FROM pg_proc WHERE oid='public.issue_booking'::regproc");
    assert.equal(writer.prosrc,writerBody);
    if (immediate) {
      const {rows:[clock]}=await c.query(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp`);
      data.activation=clock.stamp;
    }
    await seed(c,data);
    await c.query(retirementSQL(data,files[3]));
    const wait=await verify();
    if (!immediate) {
      assert(wait>0 && wait<29,'Activation must still be in the future and within 30 seconds');
      await c.query('SELECT pg_sleep($1)',[wait]);
    }
    const {rows}=await lockedTimeline(c);
    assert.equal(rows.length,1);
    assert.deepEqual(rows[0].changes,data.changes);
    assert.equal(rows[0].activation,data.activation);
    assert.equal(await inventory(c),data.inventory);
    // now() is transaction start, so the retirement function must stay dormant
    // here. Verify its 18 matches in a fresh transaction before writer activation.
    const elapsed=await verify();
    assert(elapsed<=0 && elapsed>=-10);
    await c.query('COMMIT');
  } catch(e) {
    await c.query('ROLLBACK');
    throw e;
  }
}

module.exports={ proposal, install, installSyntheticNow, retirementSQL, seed };
