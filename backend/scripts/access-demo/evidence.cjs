'use strict';

// Read-only fixture audit. No passcodes, provider secrets or financial identifiers leave this process.
module.exports = async function evidence(pool, key) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await db.query(`
      SELECT b.id, bp.status, a.id AS provision, a.device_reference, a.provider_state, a.desired_state,
        EXISTS(SELECT FROM fitpod_access.booking_access_events e WHERE e.provision_id=a.id
          AND e.event_type='REVOKE' AND e.outcome='CONFIRMED') confirmed,
        (SELECT count(*)::int FROM payments p WHERE p.booking_id=b.id AND p.status='SUCCESS') paid,
        (SELECT count(*)::int FROM booking_payment_refunds r WHERE r.booking_id=b.id) refunds,
        (SELECT count(DISTINCT p.id)::int FROM payments p
          JOIN booking_payment_refunds r ON r.original_payment_id=p.id AND r.booking_id=b.id
          JOIN wallet_transactions w ON w.id=r.wallet_transaction_id AND w.transaction_type='CREDIT'
          JOIN wallet_transactions d ON d.payment_id=p.id AND d.wallet_id=w.wallet_id AND d.transaction_type='DEDUCTION'
          WHERE p.booking_id=b.id AND p.status='SUCCESS' AND w.amount=r.amount AND r.amount=p.amount AND d.amount=p.amount) full_credits
      FROM bookings b JOIN booking_passcodes bp ON bp.booking_id=b.id
      LEFT JOIN fitpod_access.booking_access_provisions a ON a.booking_id=b.id
      WHERE b.status='CANCELLED' ORDER BY b.id`);
    const records = require('./storage.cjs')('mock.bin', key).load()?.records;
    const fs = require('node:fs');
    if (fs.existsSync('acceptance-0972')) {
      const id = fs.readFileSync('acceptance-0972', 'utf8');
      const {rows:[item]} = await db.query(`
        SELECT b.status,b.payment_status,a.id,a.provider_state,a.device_reference,
          EXISTS(SELECT FROM fitpod_access.booking_access_events e WHERE e.provision_id=a.id
            AND e.event_type='REVOKE' AND e.outcome='CONFIRMED') confirmed
        FROM bookings b JOIN fitpod_access.booking_access_provisions a ON a.booking_id=b.id
        WHERE b.id=$1 AND a.generation=1`, [id]);
      const record = records?.get('mock:' + id);
      if (!item) throw Error();
      console.log('Acceptance booking', item.status, item.payment_status, item.provider_state,
        'revocation confirmed', Boolean(item.confirmed && record && record.provision === item.id &&
          record.device === item.device_reference && record.removeAt != null && record.removeAt <= Date.now()));
    }
    for (const { id, provision, device_reference, ...info } of rows) {
      const record = records?.get('mock:' + id);
      const removed = Boolean(record && record.provision === provision && record.device === device_reference
        && record.removeAt != null && record.removeAt <= Date.now());
      console.log('Cancelled synthetic booking', { ...info, removed });
    }
    const { rows: [summary] } = await db.query(`
      SELECT (SELECT count(*) FROM fitpod_access.booking_access_events) events,
        (SELECT count(*) FROM (SELECT original_payment_id FROM booking_payment_refunds GROUP BY 1 HAVING count(*)>1) r) duplicate_refunds,
        (SELECT count(*) FROM (SELECT booking_id,customer_id FROM payments WHERE status='SUCCESS' AND booking_id IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) p) duplicate_payments`);
    console.log('Synthetic history', summary);
  } finally {
    try { await db.query('ROLLBACK'); } finally { db.release(); }
  }
};
