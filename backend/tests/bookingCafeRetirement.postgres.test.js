const assert = require('node:assert/strict');
const test = require('node:test');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { read } = require('./fixtures/bookingMigrationEvidence');

test('Cafe and top-up retirement repairs preserve the original cohort and refuse unexpected definitions', {
  skip: !pgBin, timeout: 120000,
}, async t => {
  const pool = await startFixtureDatabase(t, {
    async initialize(db) {
      await db.query(read('tests/fixtures/bookingBaseline.v1.schema.sql'));
      await db.query(read('tests/fixtures/bookingBaseline.v1.seed.sql'));
    },
  });
  const client = await pool.connect();
  try {
    await client.query(`SET timezone='UTC';
      CREATE ROLE fitpod_booking_v4;
      CREATE ROLE fitpod_booking_publisher;
      CREATE ROLE fitpod_shared_runtime;
      CREATE TABLE group_booking_workflows (booking_id uuid);
      CREATE TABLE booking_payment_refunds (booking_id uuid);
      ALTER TABLE bookings ADD COLUMN occupied_until timestamptz,
        ADD COLUMN configuration_revision int, ADD COLUMN configuration_decided_at timestamptz,
        ADD COLUMN paid_cancellation_window_minutes_snapshot int;
      ALTER TABLE payments ADD COLUMN cafe_order_id uuid;
      INSERT INTO pods (name,status) VALUES ('Fixture','AVAILABLE');
      INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,status,payment_status)
        SELECT cp.id,p.id,'SOLO',now()-interval '2 days',now()-interval '1 day',100,'COMPLETED','COMPLETED'
        FROM customer_profiles cp CROSS JOIN pods p CROSS JOIN generate_series(1,6);
      INSERT INTO booking_passcodes(booking_id,passcode_hash,status,valid_from,valid_until,created_at)
        SELECT id,'fixture','ACTIVE',start_time,end_time,start_time FROM bookings;
      INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status)
        SELECT customer_id,id,'BOOKING',100,'WALLET',id::text,'SUCCESS' FROM bookings;
      INSERT INTO payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at)
        SELECT customer_id,id,'BOOKING',50,'PAYHERE',id::text || '-extra','SUCCESS',start_time
        FROM bookings ORDER BY id LIMIT 11`);
    const eligibility = read('tests/fixtures/bookingRetirement.sql').trim();
    // Synthetic pre-Cafe evidence exists only inside the disposable cluster.
    const cohort = (await client.query(eligibility)).rows;
    assert.equal(cohort.length, 18);
    const pins = cohort.map(row => "'"+row.fingerprint+"'").join(',');
    const original = `CREATE FUNCTION public.m026_retired_ids() RETURNS SETOF uuid
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' SET datestyle='ISO, YMD'
      AS $policy$ SELECT id FROM (${eligibility}) cohort WHERE fingerprint IN (${pins}) $policy$`;
    await client.query(original);
    await client.query(`REVOKE ALL ON FUNCTION public.m026_retired_ids() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.m026_retired_ids() TO fitpod_booking_v4,fitpod_shared_runtime,fitpod_booking_publisher;
      ALTER TABLE payments ADD COLUMN cafe_cancelled_at timestamptz`);
    const count = async () => (await client.query('SELECT count(*)::int AS n FROM public.m026_retired_ids()')).rows[0].n;
    assert.equal(await count(), 0);
    const definition = async () => (await client.query(`SELECT pg_get_functiondef(oid) AS source, oid, proacl, proowner,
      encode(sha256(convert_to(regexp_replace(pg_get_functiondef(oid),'[[:space:]]+',' ','g'),'UTF8')),'hex') AS digest
      FROM pg_proc WHERE oid='public.m026_retired_ids()'::regprocedure`)).rows[0];
    const before = await definition();
    const expected = before.source
      .replace('jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)) FROM public.payments x',
        "jsonb_agg( to_jsonb(x) - 'cafe_cancelled_at' ORDER BY (to_jsonb(x) - 'cafe_cancelled_at') ) FROM public.payments x")
      .replace("AND NOT EXISTS (SELECT FROM public.payments p WHERE p.booking_id=b.id AND p.status NOT IN ('SUCCESS','FAILED'))",
        "AND NOT EXISTS ( SELECT FROM public.payments p WHERE p.booking_id=b.id AND p.status NOT IN ('SUCCESS','FAILED') ) " +
        'AND NOT EXISTS ( SELECT FROM public.payments p WHERE p.booking_id=b.id AND ( p.cafe_cancelled_at IS NOT NULL OR p.cafe_order_id IS NOT NULL ) )');
    const corrected = (await client.query(`SELECT encode(sha256(convert_to(
      regexp_replace($1,'[[:space:]]+',' ','g'),'UTF8')),'hex') AS digest`, [expected])).rows[0].digest;
    const script = read('../qualification/m026/repair-cafe-retirement.sql');
    await assert.rejects(client.query(script), /Unexpected retirement repair target/);
    const fixture = script.replace("'fitpod_db'", "'postgres'").replace("'neondb_owner'", "'fitpod_fixture'")
      .replace(/original CONSTANT text := '[0-9a-f]{64}'/, "original CONSTANT text := '" + before.digest + "'")
      .replace(/corrected CONSTANT text := '[0-9a-f]{64}'/, "corrected CONSTANT text := '" + corrected + "'");
    await client.query("SET neon.branch_id='br-green-sunset-ao1gag58'");
    await client.query(fixture);
    const after = await definition();
    assert.equal(after.digest, corrected);
    assert.deepEqual(after.proacl, before.proacl);
    assert.equal(after.proowner, before.proowner);
    assert.equal(await count(), 18);
    await client.query(fixture);
    assert.deepEqual(await definition(), after);
    for (const field of ['cafe_cancelled_at', 'cafe_order_id']) {
      await client.query('BEGIN');
      await client.query(`UPDATE payments SET ${field}=${field === 'cafe_order_id' ? 'gen_random_uuid()' : 'now()'}
        WHERE booking_id=$1`, [cohort[0].id]);
      assert.equal(await count(), 17);
      await client.query('ROLLBACK');
    }
    await client.query(`ALTER TABLE payments
      ADD COLUMN topup_request_key uuid,
      ADD COLUMN topup_cancelled_at timestamptz`);
    assert.equal(await count(), 0);
    const preflight = read('../qualification/m026/check-topup-retirement.sql');
    const fixturePreflight = preflight.replace("'fitpod_db'", "'postgres'")
      .replace("'neondb_owner'", "'fitpod_fixture'")
      .replace('96899d2b37aa0f4f791c7119ffba5b3053996e42c944c6a990e62a516ede48ea', corrected);
    const notices = [];
    const onNotice = notice => notices.push(notice.message);
    client.on('notice', onNotice);
    try {
      await client.query(fixturePreflight);
      assert.deepEqual(notices, ['Recognized today 0, with original payment projection 18, with non-null field guards 18']);
      assert.equal(await count(), 0);
      assert.deepEqual(await definition(), after);
      for (const [field, value] of [['topup_request_key', 'gen_random_uuid()'], ['topup_cancelled_at', 'now()']]) {
        await client.query(`UPDATE payments SET ${field}=${value} WHERE booking_id=$1`, [cohort[0].id]);
        await assert.rejects(client.query(fixturePreflight), /Additional retirement evidence differs/);
        await client.query('ROLLBACK');
        assert.match(notices.at(-1), /projection 18, with non-null field guards 17/);
        await client.query(`UPDATE payments SET ${field}=NULL WHERE booking_id=$1`, [cohort[0].id]);
      }
    } finally { client.off('notice', onNotice); }
    const topupRepair = read('../qualification/m026/repair-topup-retirement.sql');
    const cafeHash = (await client.query(`SELECT encode(sha256(convert_to($1,'UTF8')),'hex') AS hash`,
      [after.source])).rows[0].hash;
    const fixtureRepair = topupRepair.replace("'fitpod_db'", "'postgres'")
      .replace("'neondb_owner'", "'fitpod_fixture'")
      .replace('a24a1bc1383d956f4f105fe59b0dd2a4f7f139ed3f1745be23c806115c7009ba', cafeHash);
    const runRepair = async (script, action) => {
      await client.query('BEGIN');
      try {
        await client.query("SELECT set_config('fitpod.retirement_repair_action',$1,true)", [action]);
        await client.query(script);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    };
    const apply = () => runRepair(fixtureRepair, 'apply');
    const ids = async () => (await client.query('SELECT id FROM public.m026_retired_ids() AS r(id) ORDER BY id')).rows.map(row => row.id);
    await assert.rejects(runRepair(topupRepair, 'apply'), /Unexpected retirement repair target/);
    await assert.rejects(runRepair(fixtureRepair, 'other'), /Set the retirement repair action/);
    await client.query('UPDATE payments SET topup_request_key=gen_random_uuid() WHERE booking_id=$1', [cohort[0].id]);
    await assert.rejects(apply(), /Fixed payment projection failed historical cohort verification/);
    assert.deepEqual(await definition(), after);
    await client.query('UPDATE payments SET topup_request_key=NULL WHERE booking_id=$1', [cohort[0].id]);
    await apply();
    const repaired = await definition();
    assert.equal(repaired.oid, after.oid);
    assert.equal(repaired.proowner, after.proowner);
    assert.deepEqual(repaired.proacl, after.proacl);
    assert.ok(repaired.source.includes(pins));
    assert.deepEqual(await ids(), cohort.map(row => row.id));
    await apply();
    assert.deepEqual(await definition(), repaired);
    for (const [field, value] of [
      ['cafe_order_id', 'gen_random_uuid()'], ['cafe_cancelled_at', 'now()'],
      ['topup_request_key', 'gen_random_uuid()'], ['topup_cancelled_at', 'now()'], ['amount', 'amount+1'],
    ]) {
      await client.query('BEGIN');
      await client.query(`UPDATE payments SET ${field}=${value} WHERE booking_id=$1`, [cohort[0].id]);
      assert.deepEqual(await ids(), cohort.slice(1).map(row => row.id));
      await client.query('ROLLBACK');
    }
    await client.query('ALTER TABLE payments ADD COLUMN unrelated_fixture_note text');
    await client.query("UPDATE payments SET unrelated_fixture_note='new metadata'");
    assert.deepEqual(await ids(), cohort.map(row => row.id));
    // The rollback restores the exact Cafe definition, including its fail-closed behavior.
    await runRepair(fixtureRepair, 'rollback');
    assert.deepEqual(await definition(), after);
    assert.equal(await count(), 0);
    await runRepair(fixtureRepair, 'rollback');
    assert.deepEqual(await definition(), after);
    await client.query('ALTER TABLE payments DROP COLUMN unrelated_fixture_note');
    await apply();
    assert.deepEqual(await definition(), repaired);
    await client.query('ALTER FUNCTION public.m026_retired_ids() VOLATILE');
    await assert.rejects(apply(), /Unreviewed retirement definition/);
    await assert.rejects(runRepair(fixtureRepair, 'rollback'), /Unreviewed retirement definition/);
    await assert.rejects(client.query(fixture), /Unreviewed retirement definition/);
  } finally {
    client.release();
  }
});
