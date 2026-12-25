'use strict';

const { check, timeline } = require('../services/bookingConfigurationResolver');
const { retirementAvailable } = require('./bookingReadiness');
const { applySandboxPaymentDisposition } = require('./sandboxPaymentImpact');

// pg normally decodes timestamptz as Date, losing the final three digits.
const utc = column => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

async function coordinated(client, exclusive, work) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    const lock = exclusive ? 'UPDATE' : 'SHARE';
    const locked = await client.query('SELECT id FROM public.booking_settings WHERE id=1 FOR ' + lock);
    check(locked.rowCount === 1, 'MISSING_SETTINGS');
    const result = await work(await lockedTimeline(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function lockedTimeline(client) {
    // Separate statement after the wait. All cooperating writers take this lock first.
    const { rows:[decision] } = await client.query(`SELECT configuration_version::text AS version,
      ${utc('clock_timestamp()')} AS at FROM public.booking_settings WHERE id=1`);
    const { rows } = await client.query(`SELECT id, change_id AS change, revision_number::text AS version,
      event_type AS type, previous_revision_id AS previous, schema_version AS schema,
      ${utc('recorded_at')} AS recorded, ${utc('activates_at')} AS activation, changes,
      created_by AS actor FROM public.booking_configuration_revisions ORDER BY revision_number`);
    check(rows.length === Number(decision.version), 'REVISION_GAP');
    const plan = timeline(rows,decision);
    return { rows, decision, plan };
}

async function commitments(client, at) {
  const local = column => column + " AT TIME ZONE 'Asia/Colombo'";
  const { rows } = await client.query(`SELECT b.id, b.status, b.payment_status='COMPLETED' AS paid,
    b.booking_type='SHARED' AS "group", g.single_deadline AS shared,
    (b.payment_status='COMPLETED' AND b.status='CONFIRMED' AND NOT EXISTS (
      SELECT 1 FROM public.booking_passcodes bp WHERE bp.booking_id=b.id AND bp.created_at IS NOT NULL
    )) AS "missingAnchor",
    b.paid_cancellation_window_minutes_snapshot AS entitlement,
    ${utc('b.occupied_until')} AS until, ${utc('b.hold_expires_at')} AS hold,
    ${utc('g.invitation_expires_at')} AS invitation, ${utc('g.confirmation_expires_at')} AS review,
    to_char(${local('b.start_time')},'YYYY-MM-DD') AS date,
    to_char(${local('b.start_time')},'HH24:MI:SS.US') AS start,
    CASE WHEN (${local('b.occupied_until')})::date = (${local('b.start_time')})::date
         THEN to_char(${local('b.occupied_until')},'HH24:MI:SS.US')
         WHEN ${local('b.occupied_until')} = date_trunc('day',${local('b.start_time')}) + interval '1 day'
         THEN '24:00:00.000000' ELSE 'INVALID' END AS "end",
    p.verifying
    FROM public.bookings b LEFT JOIN public.group_booking_workflows g ON g.booking_id=b.id
    CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.payments x WHERE x.booking_id=b.id
      AND x.payment_gateway='PAYHERE' AND x.status='PENDING') AS verifying) p
    WHERE b.deleted_at IS NULL AND (p.verifying OR b.status='PENDING' OR
      (b.status IN ('CONFIRMED','COMPLETED') AND (b.occupied_until IS NULL OR b.occupied_until > $1)))
    ORDER BY b.pod_id,b.id`,[at]);
  if (rows.some(r => r.status === 'COMPLETED' && !r.until && !r.verifying)) {
    const {rows:[mode]} = await client.query(`SELECT ${retirementAvailable} AS retirement`);
    if (mode?.retirement === true) {
      const retired = new Set((await client.query('SELECT public.m026_retired_ids() AS id')).rows.map(r => r.id));
      return applySandboxPaymentDisposition(client, rows.filter(
        r => r.status !== 'COMPLETED' || r.verifying || !retired.has(r.id)
      ));
    }
  }
  return applySandboxPaymentDisposition(client, rows);
}

module.exports = { coordinated, commitments, lockedTimeline };
