'use strict';

function requireState(ok, reason) {
  if (!ok) throw Object.assign(new Error('Booking configuration unavailable.'), {
    code: 'BOOKING_NOT_READY', statusCode: 503, bookingCheck: reason,
  });
}

// Called inside the operation's transaction before acquiring any dependent lock.
// The dedicated session identity survives a missing schema or mode function.
async function readiness(client) {
  const { rows: [catalog] } = await client.query(`SELECT id,
    session_user='fitpod_booking_v4' AS restricted,
    to_regprocedure('public.booking_version_required()') IS NOT NULL AS gate,
    to_regclass('public.booking_configuration_revisions') IS NOT NULL AS revisions,
    (SELECT count(*)::int FROM pg_attribute WHERE attrelid='bookings'::regclass
      AND NOT attisdropped AND attname IN ('occupied_until','paid_cancellation_window_minutes_snapshot',
        'configuration_revision','configuration_decided_at')) AS evidence
    FROM booking_settings WHERE id=1
    AND (to_regclass('public.bookings') IS NULL OR to_regclass('public.bookings')='bookings'::regclass)
    AND (to_regclass('public.booking_settings') IS NULL OR to_regclass('public.booking_settings')='booking_settings'::regclass)`);
  requireState(catalog?.id === 1, 'SETTINGS_OR_SCHEMA');
  if (!catalog.gate) {
    requireState(!catalog.restricted && !catalog.revisions && !catalog.evidence, 'MISSING_VERSION_GATE');
    return 'legacy';
  }
  requireState(catalog.revisions && catalog.evidence === 4, 'MISSING_VERSION_EVIDENCE');
  if (catalog.restricted) {
    const lock = await client.query('SELECT id FROM public.booking_settings WHERE id=1 FOR SHARE');
    requireState(lock.rowCount === 1, 'SETTINGS_LOCK');
  }
  const {rows:[mode]} = await client.query(`SELECT public.booking_version_required() AS required,
    ${retirementAvailable} AS retirement,
    EXISTS(SELECT FROM public.booking_configuration_revisions WHERE event_type='BASELINE') AS baseline,
    EXISTS(SELECT FROM public.bookings WHERE configuration_revision IS NOT NULL) AS issued`);
  if (mode.required === false) {
    requireState(!catalog.restricted && !mode.issued, 'VERSION_GATE_CLOSED');
    return mode.baseline ? 'transition' : 'additive';
  }
  requireState(mode.required === true && catalog.restricted && mode.baseline, 'ROLE_OR_BASELINE');
  const {rows:[proof]} = await client.query(`SELECT
    (SELECT count(*) FROM pg_trigger WHERE tgenabled='O' AND
      ((tgrelid='public.bookings'::regclass AND tgname IN
       ('booking_decision_guard','booking_delete_guard','booking_truncate_guard','guard_booking_commitments'))
       OR (tgrelid='public.booking_passcodes'::regclass AND tgname IN
       ('booking_confirmation_guard','booking_confirmation_retention'))))=6 AS guards,
    NOT has_table_privilege('public.bookings','INSERT') AS restricted_insert,
    NOT EXISTS(SELECT FROM public.bookings b WHERE b.deleted_at IS NULL AND
      ${mode.retirement === true ? "NOT (b.status='COMPLETED' AND EXISTS (SELECT FROM public.m026_retired_ids() r(id) WHERE r.id=b.id)) AND" : ''}
      (b.status IN ('PENDING','CONFIRMED') OR (b.status='COMPLETED' AND
       (b.occupied_until IS NULL OR b.occupied_until>clock_timestamp()))) AND
      (b.occupied_until IS NULL OR b.paid_cancellation_window_minutes_snapshot IS NULL
       OR (b.status='PENDING' AND b.hold_expires_at IS NULL)
       OR (b.status='CONFIRMED' AND NOT EXISTS(
         SELECT FROM public.booking_passcodes p WHERE p.booking_id=b.id AND p.created_at IS NOT NULL))))
    AS commitments`);
  requireState(proof?.guards, 'BOOKING_GUARDS');
  requireState(proof.restricted_insert, 'DIRECT_INSERT_PRIVILEGE');
  requireState(proof.commitments, 'INCOMPLETE_COMMITMENTS');
  return 'versioned';
}

// Existing commitments remain actionable when the timeline cannot be read.
// Never load current policy to confirm, expire or refund an issued reservation.
async function coordinateRecovery(client) {
  const deployment = await client.query(`WITH runtime AS (
    SELECT session_user='fitpod_booking_v4' AS restricted,
      to_regclass('public.booking_settings') IS NOT NULL AS available
  ) SELECT restricted AND available AS coordinate FROM runtime`);
  if (deployment.rows?.[0]?.coordinate) {
    await client.query('SELECT id FROM public.booking_settings WHERE id=1 FOR SHARE');
  }
}

// Only the reviewed database branches may expose this optional disposition.
// Never trust a caller-supplied list or a routine owned by a runtime login.
const { TARGETS } = require('../../../config/sharedDatabaseTarget');
const retirementAvailable = `current_database()='fitpod_db'
  AND current_setting('neon.branch_id',true) IN ('${TARGETS.qualification.branch}','${TARGETS.releaseQualification.branch}','${TARGETS.production.branch}')
  AND EXISTS (SELECT FROM pg_proc p JOIN pg_class t ON t.relowner=p.proowner
    WHERE t.oid='public.bookings'::regclass AND p.oid=to_regprocedure('public.m026_retired_ids()')
      AND p.prosecdef AND p.proretset AND p.prorettype='uuid'::regtype)`;

module.exports = { readiness, coordinateRecovery, retirementAvailable };
