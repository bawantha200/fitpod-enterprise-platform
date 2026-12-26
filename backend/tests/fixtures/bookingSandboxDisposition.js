'use strict';

const assert = require('node:assert/strict');
const { read } = require('./bookingMigrationEvidence');

// Generate owner-installed SQL from the protected restored production evidence.
// The candidate rows stay outside Git and are compared using JSONB equality.
function sandboxDispositionSQL(snapshot) {
  assert.equal(snapshot.parent, 'br-green-sunset-ao1gag58');
  assert.equal(snapshot.id, 'br-purple-thunder-aoaoberu');
  assert.equal(snapshot.hash, '66925aa2f775d09d746d7191b2393cc07bfb6e9a226df0dc3fb4b3fb3882a0e4');
  const expected = snapshot.records.filter(row => row.payments?.some(p =>
    p.gateway === 'PAYHERE' && p.status === 'PENDING'));
  assert.equal(expected.length, 13);
  assert.equal(new Set(expected.map(row => row.id)).size, 13);
  for (const row of expected) {
    assert.ok(row.status === 'EXPIRED' && row.booking_type === 'SOLO' && row.ended
      && !row.deleted && row.payment_status === 'PENDING' && !row.members
      && !row.ledger && !row.passes && !row.refunds && !row.phase);
    assert.equal(row.payments.length, 1);
    const [payment] = row.payments;
    assert.ok(payment.owner && payment.has_order && !payment.paid && !payment.gateway_ref
      && Number(payment.ledger_count) === 0 && Number(payment.refunds) === 0);
  }
  const json = JSON.stringify(expected);
  assert.ok(!json.includes('$evidence$'));
  const evidence = read('tests/fixtures/bookingA12.sql');
  const projection = evidence.slice(evidence.indexOf('SELECT b.id,')).trim().replace(/;$/, '');
  assert.ok(projection.startsWith('SELECT b.id,') && projection.includes('FROM target b'));
  return `CREATE FUNCTION public.m026_sandbox_payment_disposition()
    RETURNS TABLE(booking_id uuid, cleared boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path=pg_catalog SET timezone='UTC' SET datestyle='ISO, YMD'
    AS $disposition$
      WITH expected AS (
        SELECT (value->>'id')::uuid id,value FROM
        jsonb_array_elements($evidence$${json}$evidence$::jsonb)
      ), target AS (
        SELECT b.* FROM public.bookings b JOIN expected e USING(id)
      ), actual AS (${projection})
      SELECT e.id AS booking_id, coalesce((to_jsonb(a) || jsonb_build_object(
        'minutes',a.minutes::text,'total_amount',a.total_amount::text))=e.value,false) AS cleared
      FROM expected e LEFT JOIN actual a USING(id)
      WHERE current_database()='fitpod_db'
        AND current_setting('neon.branch_id',true)='br-green-sunset-ao1gag58'
    $disposition$;
    REVOKE ALL ON FUNCTION public.m026_sandbox_payment_disposition() FROM PUBLIC;`;
}

module.exports = { sandboxDispositionSQL };
