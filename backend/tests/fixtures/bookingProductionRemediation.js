'use strict';

const assert = require('node:assert/strict');
const { migrations, read } = require('./bookingMigrationEvidence');

// Prepare operator SQL without connecting to a database.
function issuerCorrection() {
  const writer = migrations()[3];
  const original = writer.match(/CREATE FUNCTION public\.issue_booking\([\s\S]*?END \$\$;/)?.[0];
  assert.ok(original, 'Approved issuer definition missing');
  const columns = 'INSERT INTO public.bookings(customer_id,';
  const values = 'VALUES(customer,pod,kind,';
  assert.equal(original.split(columns).length, 2);
  assert.equal(original.split(values).length, 2);
  return {
    expectedBody: original.split('$$')[1],
    sql: original.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
      .replace(columns, 'INSERT INTO public.bookings(status,customer_id,')
      .replace(values, "VALUES('PENDING',customer,pod,kind,"),
  };
}

function staleSoloExpiry() {
  const source = read('src/modules/booking/repositories/bookingRepository.js')
    .split('const expireBookingHolds =')[1];
  const sql = source.match(/WITH expired AS \([\s\S]*?AS expired_count FROM expired/)?.[0];
  const predicate = "WHERE status = 'PENDING'";
  assert.ok(sql);
  assert.equal(sql.split(predicate).length, 2);
  return sql.replace(predicate, `WHERE id = $1 AND deleted_at IS NULL
            AND booking_type = 'SOLO' AND payment_status = 'PENDING'
            AND hold_expires_at = $2::timestamptz AND status = 'PENDING'`);
}

module.exports = { issuerCorrection, staleSoloExpiry };
