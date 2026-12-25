const wallet = require('../../payments/index');
const { toCents, splitGroupTotal } = require('../../../shared/money/groupBookingMoney');
const {
  inTransaction, lockWorkflow, loadParticipants, closeWorkflow, expireUnanswered,
  dbNow, stillUnpaid, updateEstimatedShares, commitGroupPayments,
} = require('./groupWalletWorkflowRepository');

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });
const notFound = () => Object.assign(new Error('Group invitation not found.'), { statusCode: 404 });
const roundOf = (booking) => Number(booking.workflow.round_number);
const deadlineOf = (booking) => roundOf(booking) === 1 ? booking.invitation_expires_at : booking.confirmation_expires_at;
const active = (person) => !person.removed_reason && ['PENDING', 'ACCEPTED', 'PAID'].includes(person.status);
const isV2 = (booking) => Number(booking.workflow?.protocol_version) === 2;
const oneDeadline = (booking) => booking.workflow.single_deadline === true;

const recordEvent = (client, booking, round, type, recipient, subject = recipient) => client.query(
  `INSERT INTO group_booking_events (booking_id, recipient_id, subject_id, round_number, event_type, payload)
   VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT DO NOTHING`,
  [booking.id, recipient.customer_id, subject.id, round, type, JSON.stringify({
    bookingId: booking.id, round,
    route: 'GroupInvitationDetails',
    params: recipient.customer_id === booking.customer_id ? { bookingId: booking.id } : { invitationId: recipient.id },
  })]
);

const authorize = async (client, participant, round, expected, submitted) => {
  if (!Number.isSafeInteger(submitted) || submitted <= 0 || expected !== submitted) {
    throw conflict('The exact wallet share changed. Refresh and authorize the updated amount.');
  }
  await client.query(
    'INSERT INTO group_booking_round_authorizations (participant_id, round_number, amount_cents) VALUES ($1, $2, $3)',
    [participant.id, round, submitted]
  );
};

const stageTwoRound = async (client, booking, request) => {
  await client.query(
    `INSERT INTO group_booking_workflows
      (booking_id, original_total, invitation_expires_at, confirmation_expires_at, protocol_version, request_key, request_fingerprint, single_deadline)
      SELECT id, total_amount, hold_expires_at, hold_expires_at, 2, $2, $3, true
        FROM bookings WHERE id=$1`,
    [booking.id, request.key, request.fingerprint]
  );
  const terms = await client.query(
    `INSERT INTO group_booking_participant_terms (participant_id, original_share)
     SELECT id, split_amount FROM booking_participants WHERE booking_id = $1 RETURNING participant_id`, [booking.id]
  );
  const participants = await loadParticipants(client, booking.id);
  const organizer = participants.find((person) => person.customer_id === booking.customer_id);
  if (!organizer || terms.rowCount !== participants.length) throw conflict('Group participants could not be recorded.');
  await authorize(client, organizer, 1, toCents(organizer.split_amount), request.amountCents);
  for (const person of participants.filter((item) => item !== organizer)) {
    await recordEvent(client, booking, 1, 'GROUP_INITIAL_INVITATION', person);
  }
};

const cancelLocked = async (client, booking, participants, reason) => {
  await expireUnanswered(client, booking.id);
  await closeWorkflow(client, booking.id, 'CANCELLED', reason);
  await client.query('UPDATE group_booking_workflows SET ready_at = NULL WHERE booking_id = $1', [booking.id]);
  for (const person of participants) await recordEvent(client, booking, roundOf(booking), 'GROUP_CANCELLED', person);
  return { phase: 'CANCELLED' };
};

const resolveRoundOne = async (client, booking, participants) => {
  if (oneDeadline(booking)) {
    const { listAcceptedBookingFriends } = require('./bookingRepository');
    const candidates = participants.filter((person) => active(person) && person.customer_id !== booking.customer_id);
    const eligible = new Set((await listAcceptedBookingFriends(booking.customer_id, client,
      candidates.map((person) => person.customer_id))).map(({ id }) => id));
    const excluded = candidates.filter(({ customer_id }) => !eligible.has(customer_id));
    if (excluded.length) {
      const ids = excluded.map(({ id }) => id);
      await client.query("UPDATE booking_participants SET status = 'EXPIRED' WHERE id = ANY($1::uuid[])", [ids]);
      await client.query("UPDATE group_booking_participant_terms SET removed_reason = 'EXPIRED' WHERE participant_id = ANY($1::uuid[])", [ids]);
      for (const person of excluded) person.status = 'EXPIRED';
    }
  }
  const remaining = participants.filter(active);
  if (remaining.length < 2) return cancelLocked(client, booking, participants, 'No eligible invited friends remain.');
  await updateEstimatedShares(client, booking, participants);
  if (oneDeadline(booking)) return openRoundTwo(client, booking);
  await client.query("UPDATE group_booking_workflows SET phase = 'REVIEW', round_number = 2, ready_at = NULL WHERE booking_id = $1",
    [booking.id]);
  if (await dbNow(client) >= Date.parse(booking.invitation_expires_at)) return openRoundTwo(client, booking);
  return { phase: 'REVIEW' };
};

const openRoundTwo = async (client, booking) => {
  const participants = await loadParticipants(client, booking.id);
  if (await dbNow(client) >= Date.parse(booking.confirmation_expires_at)) {
    return cancelLocked(client, booking, participants, 'The booking deadline passed.');
  }
  const remaining = participants.filter(active);
  if (remaining.length < 2) return cancelLocked(client, booking, participants, 'No invited friends accepted.');
  const shares = remaining.map((person) => ({ customerId: person.customer_id, amountCents: toCents(person.split_amount) }));
  const funded = await wallet.getExactBookingWalletEligibility(shares, client);
  const ids = remaining.map((person) => person.id);
  // Legacy manually sent rounds may contain organizer or friend consent. Ask everyone again on recovery.
  await client.query('DELETE FROM group_booking_round_authorizations WHERE round_number = 2 AND participant_id = ANY($1::uuid[])', [ids]);
  await client.query(`INSERT INTO group_booking_round_two_requests (participant_id, amount_cents, wallet_eligible_at_open)
    SELECT * FROM unnest($1::uuid[], $2::bigint[], $3::boolean[])`,
  [ids, shares.map((share) => share.amountCents), shares.map((share) => funded.has(share.customerId))]);
  await client.query("UPDATE booking_participants SET status = 'PENDING' WHERE id = ANY($1::uuid[])", [ids]);
  for (const person of remaining) await recordEvent(client, booking, 2, 'GROUP_UPDATED_INVITATION', person);
  const opened = await client.query(`UPDATE group_booking_workflows SET phase = 'INVITING', round_number = 2, ready_at = NULL, confirmed_by = NULL
    WHERE booking_id = $1 AND clock_timestamp() < confirmation_expires_at`, [booking.id]);
  if (opened.rowCount !== 1) throw conflict('The booking deadline passed while updating the requests.');
  return { phase: 'INVITING' };
};

const eligibleFriends = async (client, organizerId, ids) => {
  const { listAcceptedBookingFriends } = require('./bookingRepository');
  return (await listAcceptedBookingFriends(organizerId, client, ids)).length === ids.length;
};

const respondTwoRound = ({ bookingId, customerId, round, response, amountCents, cancelledInvitationId }, executor) => inTransaction(async (client) => {
  const booking = await lockWorkflow(client, bookingId);
  const now = await dbNow(client);
  if (!isV2(booking) || !stillUnpaid(booking) || booking.phase !== 'INVITING' || round !== roundOf(booking)
    || now >= Date.parse(deadlineOf(booking)) || (!oneDeadline(booking) && round === 2 && now < Date.parse(booking.invitation_expires_at))) {
    throw conflict('This request is no longer open. Refresh to see the latest booking status.');
  }
  const participants = await loadParticipants(client, bookingId);
  const isOrganizer = customerId === booking.customer_id;
  const removing = Boolean(cancelledInvitationId);
  if (removing && (!isOrganizer || round !== 1)) throw notFound();
  const person = participants.find((participant) => active(participant)
    && (removing ? participant.id === cancelledInvitationId && participant.customer_id !== customerId : participant.customer_id === customerId));
  if (!person || (!removing && isOrganizer && round === 1)) throw notFound();
  if (person.status !== 'PENDING') throw conflict('You already responded to this request.');
  if (!['ACCEPTED', 'DECLINED'].includes(response)) throw conflict('Invalid invitation response.');
  const share = toCents(person.split_amount);
  if (round === 2) {
    const { rows: [request] } = await client.query('SELECT amount_cents FROM group_booking_round_two_requests WHERE participant_id = $1', [person.id]);
    if (!request || Number(request.amount_cents) !== share) throw conflict('The revised wallet request is not open. Refresh the invitation.');
  }
  if (response === 'ACCEPTED') {
    if (!isOrganizer && !await eligibleFriends(client, booking.customer_id, [customerId])) throw conflict('The friendship is no longer eligible.');
    if (!(await wallet.getBookingWalletEligibility([customerId], share, client)).has(customerId)) {
      throw conflict('Your wallet does not cover this share.');
    }
    await authorize(client, person, round, share, amountCents);
  }
  const changed = await client.query(
    `UPDATE booking_participants SET status = $2 WHERE id = $1 AND status = 'PENDING' AND clock_timestamp() < $3`,
    [person.id, response, deadlineOf(booking)]
  );
  if (changed.rowCount !== 1) throw conflict('This invitation deadline has passed.');
  if (oneDeadline(booking) && response === 'ACCEPTED') {
    await client.query('UPDATE booking_participants SET accepted_at = COALESCE(accepted_at, clock_timestamp()) WHERE id = $1', [person.id]);
  }
  person.status = response;
  if (response === 'DECLINED') {
    person.removed_reason = removing ? 'ORGANIZER_CANCELLED' : 'REJECTED';
    await client.query('UPDATE group_booking_participant_terms SET removed_reason = $2 WHERE participant_id = $1', [person.id, person.removed_reason]);
    if (!removing && !isOrganizer) await recordEvent(client, booking, round, 'GROUP_PARTICIPANT_REJECTED',
      participants.find((item) => item.customer_id === booking.customer_id), person);
    if (round === 2) return cancelLocked(client, booking, participants, 'A participant rejected the updated request.');
    if (oneDeadline(booking)) return resolveRoundOne(client, booking, participants);
  }
  const remaining = participants.filter(active);
  if (remaining.some((item) => item.status === 'PENDING')) return { phase: 'INVITING' };
  if (round === 1 && participants.some((item) => item.removed_reason)) return resolveRoundOne(client, booking, participants);
  await client.query('UPDATE group_booking_workflows SET ready_at = clock_timestamp() WHERE booking_id = $1', [bookingId]);
  return { phase: 'INVITING', ready: true };
}, executor);

const cancelTwoRound = ({ bookingId, customerId }, executor) => inTransaction(async (client) => {
  const booking = await lockWorkflow(client, bookingId);
  if (booking.customer_id !== customerId || !isV2(booking)) throw notFound();
  if (booking.status === 'CANCELLED') return { cancelled: true };
  if (!stillUnpaid(booking)) throw conflict('A paid or closed group cannot be cancelled.');
  await cancelLocked(client, booking, await loadParticipants(client, bookingId), 'The organizer cancelled this group booking.');
  return { cancelled: true };
}, executor);

const processTwoRound = (bookingId, executor) => inTransaction(async (client) => {
  const booking = await lockWorkflow(client, bookingId);
  if (!isV2(booking)) return { phase: booking.phase };
  if (booking.status === 'EXPIRED' && booking.payment_status === 'PENDING' && ['INVITING', 'REVIEW'].includes(booking.phase)) {
    return cancelLocked(client, booking, await loadParticipants(client, bookingId), 'The final group booking deadline ended.');
  }
  if (!stillUnpaid(booking)) return { phase: booking.phase };
  const now = await dbNow(client);
  const round = roundOf(booking);
  if (now >= Date.parse(booking.confirmation_expires_at)) {
    return cancelLocked(client, booking, await loadParticipants(client, bookingId), 'The booking deadline passed.');
  }
  if (booking.phase === 'REVIEW' || (round === 2 && booking.phase === 'INVITING' && booking.workflow.confirmed_by)) {
    return now >= Date.parse(booking.invitation_expires_at) ? openRoundTwo(client, booking) : { phase: booking.phase };
  }
  if (booking.phase !== 'INVITING') return { phase: booking.phase };
  if (now >= Date.parse(deadlineOf(booking))) {
    if (booking.workflow.ready_at) return cancelLocked(client, booking, await loadParticipants(client, bookingId), 'Payment missed the invitation deadline.');
    await expireUnanswered(client, bookingId);
    return resolveRoundOne(client, booking, await loadParticipants(client, bookingId));
  }
  if (!booking.workflow.ready_at) return { phase: 'INVITING' };
  const participants = await loadParticipants(client, bookingId);
  const accepted = participants.filter(active);
  const friends = accepted.filter((person) => person.customer_id !== booking.customer_id);
  const quote = await client.query('SELECT sum(segment_amount) AS total FROM booking_price_breakdowns WHERE booking_id = $1', [bookingId]);
  const total = toCents(booking.total_amount);
  const byCustomer = new Map(accepted.map((person) => [person.customer_id, person]));
  const issued = booking.occupied_until != null;
  const retirement = issued && (await client.query(
    `SELECT ${require('./bookingReadiness').retirementAvailable} AS enabled`
  )).rows[0]?.enabled === true;
  const pod = await client.query(
    `SELECT p.id FROM pods p ${issued ? '' : 'JOIN booking_settings s ON s.id = 1'}
      WHERE p.id = $1 AND p.status = 'AVAILABLE' AND p.deleted_at IS NULL AND p.capacity >= $5
        AND $3::timestamptz > clock_timestamp() AND NOT EXISTS (
          SELECT 1 FROM bookings b WHERE b.pod_id = p.id AND b.id <> $2 AND b.deleted_at IS NULL
          ${retirement ? "AND NOT (b.status='COMPLETED' AND EXISTS (SELECT FROM public.m026_retired_ids() r(id) WHERE r.id=b.id))" : ''}
          AND ((b.status IN ('CONFIRMED', 'COMPLETED') AND b.payment_status = 'COMPLETED')
            OR (b.status = 'PENDING' AND b.hold_expires_at > clock_timestamp()))
          AND b.start_time < $4::timestamptz ${issued ? '' : "+ s.changeover_duration_minutes * interval '1 minute'"}
          AND ${issued ? "coalesce(b.occupied_until,'infinity'::timestamptz)" :
            "b.end_time + s.changeover_duration_minutes * interval '1 minute'"} > $3::timestamptz
        )`, [booking.pod_id, bookingId, booking.start_time, booking.occupied_until ?? booking.end_time, accepted.length]
  );
  if (!pod.rowCount || !friends.length || !byCustomer.has(booking.customer_id) || accepted.some((person) => person.status !== 'ACCEPTED')
    || !quote.rows[0]?.total || toCents(quote.rows[0].total) !== total || toCents(booking.original_total) !== total
    || (round === 1 && accepted.length !== participants.length)
    || !await eligibleFriends(client, booking.customer_id, friends.map((person) => person.customer_id))) {
    return cancelLocked(client, booking, participants, 'The reserved session or group is no longer eligible.');
  }
  const shares = splitGroupTotal(total, booking.customer_id, friends.map((person) => person.customer_id));
  const authorizations = await client.query(
    `SELECT a.participant_id, a.amount_cents FROM group_booking_round_authorizations a
      WHERE a.round_number = $1 AND a.participant_id = ANY($2::uuid[]) AND a.authorized_at < $3
        AND ($1 = 1 OR EXISTS (SELECT 1 FROM group_booking_round_two_requests r WHERE r.participant_id = a.participant_id
          AND r.amount_cents = a.amount_cents AND a.authorized_at >= r.created_at))`,
    [round, accepted.map((person) => person.id), deadlineOf(booking)]
  );
  const consent = new Map(authorizations.rows.map((row) => [row.participant_id, Number(row.amount_cents)]));
  const charges = shares.map((share) => ({ ...share, authorizedCents: consent.get(byCustomer.get(share.customerId).id) }));
  if (charges.some((charge) => charge.authorizedCents !== charge.amountCents)) {
    return cancelLocked(client, booking, participants, 'An exact payment authorization was missing for this request.');
  }
  await client.query('SAVEPOINT group_settlement');
  try {
    await commitGroupPayments(client, {
      booking, shares, charges, deadline: deadlineOf(booking), byCustomer,
      organizerApproval: round === 2 ? booking.customer_id : null,
    });
  } catch (error) {
    if (error.code !== 'GROUP_INSUFFICIENT_FUNDS') throw error;
    await client.query('ROLLBACK TO SAVEPOINT group_settlement');
    return cancelLocked(client, booking, participants, 'A participant had insufficient wallet funds.');
  }
  await client.query('UPDATE group_booking_workflows SET ready_at = NULL WHERE booking_id = $1', [bookingId]);
  for (const person of accepted) await recordEvent(client, booking, round, 'GROUP_CONFIRMED', person);
  return { phase: 'SETTLED' };
}, executor);

const dispatchTwoRound = async (executor) => {
  const { rows } = await executor.query(
    `SELECT booking_id FROM group_booking_workflows
       WHERE protocol_version = 2 AND phase IN ('INVITING', 'REVIEW')
       AND (ready_at IS NOT NULL OR confirmation_expires_at <= clock_timestamp()
         OR (invitation_expires_at <= clock_timestamp() AND (round_number = 1 OR phase = 'REVIEW' OR confirmed_by IS NOT NULL)))
      ORDER BY COALESCE(ready_at, invitation_expires_at), booking_id LIMIT 40`
  );
  for (const { booking_id: id } of rows) {
    try { await processTwoRound(id, executor); }
    catch (error) { console.error('Two-round group processing will retry.', { code: error.code }); }
  }
};

module.exports = { stageTwoRound, respondTwoRound, cancelTwoRound, processTwoRound, dispatchTwoRound };
