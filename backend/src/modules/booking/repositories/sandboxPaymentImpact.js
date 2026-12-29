'use strict';

const { TARGETS } = require('../../../config/sharedDatabaseTarget');

// Read the optional, owner-controlled disposition only on the pinned shared
// development database. The ordinary impact query remains the default.
async function applySandboxPaymentDisposition(client, rows, podId = null) {
  const { rows: [scope] } = await client.query(`SELECT
    current_database()='fitpod_db'
    AND current_setting('neon.branch_id',true)='${TARGETS.production.branch}'
    AND EXISTS (
      SELECT FROM pg_proc p JOIN pg_class t ON t.relowner=p.proowner
      WHERE t.oid='public.bookings'::regclass
        AND p.oid=to_regprocedure('public.m026_sandbox_payment_disposition()')
        AND p.prosecdef AND p.proretset
        AND p.proconfig @> ARRAY['search_path=pg_catalog']
    ) AS enabled`);
  if (scope?.enabled !== true) return rows;

  const { rows: dispositions } = await client.query(`
    SELECT d.booking_id, d.cleared FROM public.m026_sandbox_payment_disposition() d
    LEFT JOIN public.bookings b ON b.id=d.booking_id
    WHERE $1::uuid IS NULL OR b.pod_id=$1 OR b.id IS NULL`, [podId]);
  return applyDispositions(rows, dispositions);
}

function applyDispositions(rows, dispositions) {
  const reviewed = new Map(dispositions.map(row => [row.booking_id, row.cleared]));
  const current = new Set(rows.map(row => row.id));
  const retained = rows.filter(row =>
    !(reviewed.get(row.id) === true && row.status === 'EXPIRED' && row.verifying === true)
  ).map(row => reviewed.has(row.id) && reviewed.get(row.id) !== true
    ? { ...row, verifying: true, until: null }
    : row);
  // A changed payment may no longer be PENDING and would disappear from the
  // ordinary query. Its drift still blocks publication.
  for (const id of reviewed.keys()) {
    if (!current.has(id)) retained.push({ id, status: 'EXPIRED', verifying: true, until: null });
  }
  return retained;
}

module.exports = { applySandboxPaymentDisposition, applyDispositions };
