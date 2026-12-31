'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startFixtureDatabase, pgBin } = require('./fixtures/staffSessionPostgres');
const { migrations, inspect, read, requireObserver } = require('./fixtures/bookingMigrationEvidence');

test('M02.6 disposable migration evidence and closed barriers', {skip:!pgBin || process.env.M02_LOCAL_PG !== '1',timeout:120000}, async t => {
  const scripts = migrations();
  const pool = await startFixtureDatabase(t, {initialize:async db=>{
    for (const file of ['schema','seed']) await db.query(read('tests/fixtures/bookingBaseline.v1.'+file+'.sql'));
    for (const file of ['20261206_group_wallet_workflows','20261207_two_round_group_bookings',
      '20261208_automatic_group_round_two','20261209_group_booking_shared_deadline',
      '20261210_paid_booking_refunds','20261211_allow_wallet_refund_credits'])
      await db.query(read('migrations/'+file+'.sql'));
  }});
  const c = await pool.connect();
  async function check(stage) {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      await c.query('SET LOCAL ROLE pg_read_all_data');
      return await inspect(c,stage,5);
    } finally { await c.query('ROLLBACK'); }
  }
  try {
    await assert.rejects(requireObserver(c,'br-nonexistent','postgres','fitpod_fixture'), /isolation gate failed/);
    const clean = await check('legacy');
    assert.deepEqual(clean.blockers,[]);
    await c.query(`INSERT INTO pods(name,status) VALUES ('local','AVAILABLE');
      INSERT INTO bookings(customer_id,pod_id,booking_type,start_time,end_time,total_amount,hold_expires_at)
      SELECT '20000000-0000-4000-8000-000000000001',id,'SOLO',now()+interval '1 day',
      now()+interval '25 hours',1500,now()+interval '5 minutes' FROM pods LIMIT 1`);
    const pending = await check('legacy');
    assert.deepEqual(pending.blockers,['pending']);
    await c.query("UPDATE public.bookings SET status='CONFIRMED',payment_status='COMPLETED',hold_expires_at=NULL");
    const before = await check('legacy');
    assert.deepEqual(before.blockers,['issued_history','missing_paid_anchor']);
    assert.notEqual(before.inventory,clean.inventory);
    for (const sql of scripts) await c.query(sql);
    const after = await check('additive');
    assert.deepEqual(after,{...before,runtime:'not-provisioned',
      retirement:{total:'0',elapsed_access:'0',unknown_occupancy:'0',retired:'0'}});
    await assert.rejects(c.query('INSERT INTO public.booking_configuration_revisions DEFAULT VALUES'),{code:'42501'});
    await assert.rejects(c.query('SELECT public.issue_booking(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)'),{code:'42501'});
    assert.deepEqual(await check('additive'),after);
    t.diagnostic('Observer denial, pending and missing-anchor gates, five migrations, preserved history, closed barriers');
  } finally { c.release(); }
});
