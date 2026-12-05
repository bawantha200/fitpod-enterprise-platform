const pool = require('../config/db');
const wallet = require('./walletRepository');
const { toCents, toDecimal, splitGroupTotal } = require('../utils/groupBookingMoney');
const { randomInt } = require('node:crypto');
const { encryptPasscode, hashPasscode } = require('../utils/passcodeCrypto');

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });

const inTransaction = async (work, executor = pool) => {
  const client = await executor.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '5s'");
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Called only by the staged creation path while the pod and newly inserted booking are locked.
const stageGroupWorkflow = async (client, { booking, organizerAuthorization }) => {
  if (!Number.isSafeInteger(organizerAuthorization?.maxCents) || organizerAuthorization.maxCents <= 0
    || !organizerAuthorization.version) throw conflict('Organizer authorization is required.');
  await client.query(
    `INSERT INTO group_booking_workflows (booking_id, original_total, invitation_expires_at, confirmation_expires_at)
      VALUES ($1, $2, $3, $3::timestamptz + INTERVAL '5 minutes')`, [booking.id, booking.total_amount, booking.hold_expires_at]
  );
  // Publish the hard reservation ceiling from the outset. The invitation still expires at the original deadline.
  await client.query(
    `UPDATE bookings b SET hold_expires_at = g.confirmation_expires_at
      FROM group_booking_workflows g WHERE b.id = $1 AND g.booking_id = b.id`, [booking.id]
  );
  const result = await client.query(
    `INSERT INTO group_booking_participant_terms (participant_id, original_share, authorized_max_cents, authorized_at, authorization_version)
      SELECT p.id, p.split_amount, CASE WHEN p.customer_id = $2 THEN $3::bigint END,
             CASE WHEN p.customer_id = $2 THEN clock_timestamp() END,
             CASE WHEN p.customer_id = $2 THEN $4 END
        FROM booking_participants p WHERE p.booking_id = $1
      RETURNING original_share, authorized_max_cents`, [booking.id, booking.customer_id, organizerAuthorization.maxCents, organizerAuthorization.version]
  );
  const organizer = result.rows.find((row) => row.authorized_max_cents != null);
  if (!organizer || toCents(organizer.original_share) > organizerAuthorization.maxCents) throw conflict('Organizer authorization does not cover the estimated share.');
};

const lockWorkflow = async (client, bookingId) => {
  // Pod first matches reservation creation. The booking and phase cannot be replaced while locked.
  await client.query(`SELECT p.id FROM pods p JOIN bookings b ON b.pod_id = p.id WHERE b.id = $1 FOR UPDATE OF p`, [bookingId]);
  const { rows } = await client.query(
    `SELECT b.*, g.phase, g.invitation_expires_at, g.confirmation_expires_at, g.original_total
       FROM bookings b JOIN group_booking_workflows g ON g.booking_id = b.id
      WHERE b.id = $1 AND b.booking_type = 'SHARED' AND b.deleted_at IS NULL FOR UPDATE OF b, g`, [bookingId]
  );
  if (!rows[0]) throw Object.assign(new Error('Group workflow not found.'), { statusCode: 404 });
  return rows[0];
};

const loadParticipants = async (client, bookingId) => (await client.query(
  `SELECT p.id, p.customer_id, p.status, p.split_amount, t.original_share, t.authorized_max_cents,
          t.authorization_version, t.removed_reason
     FROM booking_participants p LEFT JOIN group_booking_participant_terms t ON t.participant_id = p.id
    WHERE p.booking_id = $1 ORDER BY p.customer_id`, [bookingId]
)).rows;

const closeWorkflow = async (client, id, phase, reason) => {
  await client.query(
    `UPDATE bookings SET status = $2, cancellation_reason = $3,
      cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN clock_timestamp() ELSE cancelled_at END,
      updated_at = clock_timestamp() WHERE id = $1`, [id, phase, reason]
  );
  await client.query('UPDATE group_booking_workflows SET phase = $2 WHERE booking_id = $1', [id, phase]);
};

const expireUnanswered = async (client, id) => {
  await client.query(
    `WITH unanswered AS (
       UPDATE booking_participants SET status = 'EXPIRED' WHERE booking_id = $1 AND status = 'PENDING' RETURNING id
     ) UPDATE group_booking_participant_terms t SET removed_reason = 'EXPIRED' FROM unanswered u WHERE t.participant_id = u.id`, [id]
  );
};

const dbNow = async (client) => (await client.query('SELECT clock_timestamp() AS now')).rows[0].now.getTime();
const stillUnpaid = (booking) => booking.status === 'PENDING' && booking.payment_status === 'PENDING';

const updateEstimatedShares = async (client, booking, participants) => {
  const eligible = participants.filter((person) => ['ACCEPTED', 'PENDING'].includes(person.status));
  const shares = splitGroupTotal(toCents(booking.original_total), booking.customer_id,
    eligible.filter((person) => person.customer_id !== booking.customer_id).map((person) => person.customer_id));
  const byCustomer = new Map(shares.map((share) => [share.customerId, share.amountCents]));
  for (const person of participants) {
    await client.query('UPDATE booking_participants SET split_amount = $2 WHERE id = $1',
      [person.id, toDecimal(byCustomer.get(person.customer_id) || 0)]);
  }
};

const recordGroupResponse = async ({ bookingId, customerId, actorId = customerId, response, authorization }, executor) => (
  inTransaction(async (client) => {
    const booking = await lockWorkflow(client, bookingId);
    if (!stillUnpaid(booking) || booking.phase !== 'INVITING' || await dbNow(client) >= Date.parse(booking.invitation_expires_at)) {
      throw conflict('The invitation deadline has passed or the group is closed.');
    }
    const participants = await loadParticipants(client, bookingId);
    const participant = participants.find((person) => person.customer_id === customerId && person.status === 'PENDING');
    const removing = response === 'ORGANIZER_CANCELLED';
    if (!participant || customerId === booking.customer_id || (removing ? actorId !== booking.customer_id : actorId !== customerId)) {
      throw Object.assign(new Error('Pending invitation not found.'), { statusCode: 404 });
    }
    if (!['ACCEPTED', 'DECLINED', 'ORGANIZER_CANCELLED'].includes(response)) throw conflict('Invalid invitation response.');
    if (response === 'ACCEPTED') {
      const share = toCents(participant.split_amount);
      if (!Number.isSafeInteger(authorization?.maxCents) || authorization.maxCents <= 0 || authorization.maxCents < share || !authorization.version) throw conflict('The estimated share requires explicit wallet authorization.');
      const { listAcceptedBookingFriends } = require('./bookingRepository');
      if (!(await listAcceptedBookingFriends(booking.customer_id, client, [customerId])).length) {
        throw conflict('The friendship is no longer eligible for this group.');
      }
      if (!(await wallet.getBookingWalletEligibility([customerId], share, client)).has(customerId)) {
        throw conflict('Your wallet does not cover the estimated share.');
      }
      await client.query(
        `UPDATE group_booking_participant_terms SET authorized_max_cents = $2, authorization_version = $3,
          authorized_at = clock_timestamp() WHERE participant_id = $1`, [participant.id, authorization.maxCents, authorization.version]
      );
    }
    const status = removing ? 'EXPIRED' : response;
    const changed = await client.query(
      `UPDATE booking_participants SET status = $2 WHERE id = $1 AND EXISTS (
        SELECT 1 FROM group_booking_workflows WHERE booking_id = $3 AND invitation_expires_at > clock_timestamp()
      )`, [participant.id, status, bookingId]
    );
    if (!changed.rowCount) throw conflict('The invitation deadline has passed.');
    if (response !== 'ACCEPTED') {
      await client.query('UPDATE group_booking_participant_terms SET removed_reason = $2 WHERE participant_id = $1',
        [participant.id, removing ? response : 'REJECTED']);
      participant.status = status;
      await updateEstimatedShares(client, booking, participants);
    }
    return { responded: true, requiresReview: response !== 'ACCEPTED' || participants.some((person) => person.removed_reason) };
  }, executor)
);

const advanceGroupDeadline = async (bookingId, executor) => inTransaction(async (client) => {
  const booking = await lockWorkflow(client, bookingId);
  if (!stillUnpaid(booking)) {
    if (['CANCELLED', 'EXPIRED'].includes(booking.status) && ['INVITING', 'REVIEW'].includes(booking.phase)) {
      await client.query('UPDATE group_booking_workflows SET phase = $2 WHERE booking_id = $1', [bookingId, booking.status]);
      return { phase: booking.status };
    }
    return { phase: booking.phase };
  }
  const now = await dbNow(client);
  if (booking.phase === 'INVITING' && now >= Date.parse(booking.invitation_expires_at)) {
    await expireUnanswered(client, bookingId);
    const participants = await loadParticipants(client, bookingId);
    if (!participants.some((person) => person.customer_id !== booking.customer_id && person.status === 'ACCEPTED')) {
      await closeWorkflow(client, bookingId, 'CANCELLED', 'No invited friends accepted.');
      return { phase: 'CANCELLED' };
    }
    if (now < Date.parse(booking.confirmation_expires_at)) {
      await updateEstimatedShares(client, booking, participants);
      await client.query("UPDATE group_booking_workflows SET phase = 'REVIEW' WHERE booking_id = $1", [bookingId]);
      return { phase: 'REVIEW' };
    }
  }
  if (now >= Date.parse(booking.confirmation_expires_at) && ['INVITING', 'REVIEW'].includes(booking.phase)) {
    await closeWorkflow(client, bookingId, 'EXPIRED', 'Organizer confirmation deadline expired.');
    return { phase: 'EXPIRED' };
  }
  return { phase: booking.phase };
}, executor);

const recoverGroupDeadlines = async (executor = pool) => {
  const schema = await executor.query("SELECT to_regclass('group_booking_workflows') AS workflows");
  if (!schema.rows[0]?.workflows) return;
  const { rows } = await executor.query(
    `SELECT booking_id FROM group_booking_workflows
      WHERE (phase = 'INVITING' AND invitation_expires_at <= clock_timestamp())
         OR (phase = 'REVIEW' AND confirmation_expires_at <= clock_timestamp())
      ORDER BY invitation_expires_at LIMIT 40`
  );
  for (const { booking_id: id } of rows) {
    try { await advanceGroupDeadline(id, executor); }
    catch (error) { console.error('Group deadline recovery failed.', { bookingId: id, code: error.code }); }
  }
};

const getWorkflowViews = async (bookingIds, executor = pool) => {
  if (!bookingIds.length) return new Map();
  const schema = await executor.query("SELECT to_regclass('group_booking_workflows') AS workflows");
  if (!schema.rows[0]?.workflows) return new Map();
  const { rows } = await executor.query(
    `SELECT g.booking_id, g.phase, g.invitation_expires_at, g.confirmation_expires_at, g.original_total,
            b.cancellation_reason,
            (SELECT json_agg(json_build_object('id', p.id, 'original_share', t.original_share,
                      'removed_reason', t.removed_reason, 'status', p.status) ORDER BY p.id)
               FROM booking_participants p JOIN group_booking_participant_terms t ON t.participant_id = p.id
              WHERE p.booking_id = g.booking_id) AS participants
       FROM group_booking_workflows g JOIN bookings b ON b.id = g.booking_id WHERE g.booking_id = ANY($1::uuid[])`, [bookingIds]
  );
  return new Map(rows.map((row) => [row.booking_id, row]));
};
const getWorkflowView = async (bookingId) => (await getWorkflowViews([bookingId])).get(bookingId) || null;

// Internal only. The HTTP creation route and live settlement dispatcher remain gated.
const settleGroupWorkflow = async ({ bookingId, organizerApproval, authorizationVersion }, executor) => (
  inTransaction(async (client) => {
    const booking = await lockWorkflow(client, bookingId);
    if (booking.phase === 'SETTLED' && ['CONFIRMED', 'COMPLETED'].includes(booking.status)
      && booking.payment_status === 'COMPLETED') return { bookingId, alreadySettled: true };
    if (!stillUnpaid(booking) || !authorizationVersion) throw conflict('Group is not eligible for settlement.');
    const participants = await loadParticipants(client, bookingId);
    const accepted = participants.filter((person) => person.status === 'ACCEPTED');
    const reviewing = booking.phase === 'REVIEW';
    const deadline = reviewing ? booking.confirmation_expires_at : booking.invitation_expires_at;
    if ((reviewing ? organizerApproval !== booking.customer_id : booking.phase !== 'INVITING' || accepted.length !== participants.length)
      || accepted.length < 2 || !accepted.some((person) => person.customer_id === booking.customer_id)
      || await dbNow(client) >= Date.parse(deadline)) throw conflict('Group is not eligible for settlement.');
    const quote = await client.query(
      'SELECT sum(segment_amount) AS total FROM booking_price_breakdowns WHERE booking_id = $1', [bookingId]
    );
    const total = toCents(booking.original_total);
    if (quote.rows[0]?.total == null || toCents(quote.rows[0].total) !== total || toCents(booking.total_amount) !== total) {
      throw conflict('The booking quote has changed.');
    }
    const shares = splitGroupTotal(total, booking.customer_id, accepted.filter((person) => person.customer_id !== booking.customer_id).map((person) => person.customer_id));
    const { listAcceptedBookingFriends } = require('./bookingRepository');
    const friends = shares.slice(1).map((share) => share.customerId);
    if ((await listAcceptedBookingFriends(booking.customer_id, client, friends)).length !== friends.length) {
      throw conflict('A friendship is no longer eligible for this group.');
    }
    const byCustomer = new Map(accepted.map((person) => [person.customer_id, person]));
    const charges = shares.map((share) => ({
      ...share, authorizedCents: byCustomer.get(share.customerId).authorization_version === authorizationVersion
        ? Number(byCustomer.get(share.customerId).authorized_max_cents) : 0,
    }));
    const payments = await wallet.debitGroupBookingWallets(client, { bookingId, charges });
    for (const share of shares) {
      await client.query("UPDATE booking_participants SET status = 'PAID', split_amount = $2 WHERE id = $1",
        [byCustomer.get(share.customerId).id, toDecimal(share.amountCents)]);
    }
    const passcode = String(randomInt(100000, 1000000));
    const encrypted = encryptPasscode(passcode);
    await client.query(
      `INSERT INTO booking_passcodes
         (booking_id, passcode_hash, passcode_ciphertext, passcode_iv, passcode_auth_tag, valid_from, valid_until, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')`,
      [bookingId, hashPasscode(passcode), encrypted.ciphertext, encrypted.iv, encrypted.authTag, booking.start_time, booking.end_time]
    );
    const confirmed = await client.query(
      `UPDATE bookings SET status = 'CONFIRMED', payment_status = 'COMPLETED', hold_expires_at = NULL, updated_at = clock_timestamp()
        WHERE id = $1 AND status = 'PENDING' AND payment_status = 'PENDING' AND clock_timestamp() < $2`,
      [bookingId, deadline]
    );
    if (confirmed.rowCount !== 1) throw conflict('Group settlement missed the deadline.');
    await client.query("UPDATE group_booking_workflows SET phase = 'SETTLED', confirmed_by = $2 WHERE booking_id = $1",
      [bookingId, reviewing ? organizerApproval : null]);
    return { bookingId, payments };
  }, executor)
);

module.exports = { stageGroupWorkflow, recordGroupResponse, advanceGroupDeadline, recoverGroupDeadlines, getWorkflowView, getWorkflowViews, settleGroupWorkflow };
