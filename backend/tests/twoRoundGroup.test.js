const test = require('node:test');
const assert = require('node:assert/strict');
const { processTwoRound, respondTwoRound } = require('../src/modules/booking/repositories/twoRoundGroupRepository');

const invitationDeadline = new Date('2026-12-06T12:05:00Z');
const finalDeadline = new Date('2026-12-06T12:10:00Z');
const people = [
  { id: 'organizer-request', customer_id: 'organizer', status: 'ACCEPTED', split_amount: '1000.00' },
  { id: 'friend-request', customer_id: 'friend', status: 'ACCEPTED', split_amount: '999.99' },
  { id: 'rejected-request', customer_id: 'rejected', status: 'DECLINED', removed_reason: 'REJECTED', split_amount: '0' },
];

function fixture({ now = invitationDeadline, phase = 'REVIEW', round = 2, members = people, requestedCents } = {}) {
  const calls = [];
  const booking = {
    id: 'booking', customer_id: 'organizer', phase, status: 'PENDING', payment_status: 'PENDING',
    workflow: { protocol_version: 2, round_number: round },
    invitation_expires_at: invitationDeadline, confirmation_expires_at: finalDeadline,
  };
  const executor = { async connect() { return {
    release() {},
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('FOR UPDATE OF p')) return { rows: [] };
      if (sql.includes('to_jsonb(g) AS workflow')) return { rows: [booking] };
      if (sql.includes('AS now')) return { rows: [{ now }] };
      if (sql.includes('t.removed_reason')) return { rows: members.map((person) => ({ ...person })) };
      if (sql.includes('FROM wallets')) return { rows: [{ customer_id: 'organizer' }] };
      if (sql.includes('SELECT amount_cents FROM group_booking_round_two_requests')) {
        return { rows: requestedCents == null ? [] : [{ amount_cents: requestedCents }] };
      }
      if (sql.startsWith('SELECT')) throw new Error(`Unexpected query: ${sql}`);
      return { rowCount: 1 };
    },
  }; } };
  return { executor, calls };
}

test('scheduled Round 02 stays closed before the original boundary and opens for every remaining participant', async () => {
  const waiting = fixture({ now: new Date(invitationDeadline.getTime() - 1) });
  assert.deepEqual(await processTwoRound('booking', waiting.executor), { phase: 'REVIEW' });
  assert.ok(waiting.calls.every(({ sql }) => !sql.includes('INSERT')));

  const opening = fixture();
  assert.deepEqual(await processTwoRound('booking', opening.executor), { phase: 'INVITING' });
  const requests = opening.calls.find(({ sql }) => sql.includes('INSERT INTO group_booking_round_two_requests'));
  assert.deepEqual(requests.params, [['organizer-request', 'friend-request'], [100000, 99999], [true, false]]);
  assert.ok(opening.calls.some(({ sql }) => sql.includes("SET status = 'PENDING' WHERE id = ANY")));
  assert.ok(opening.calls.every(({ sql }) => !sql.includes('INSERT INTO group_booking_round_authorizations')));
  assert.deepEqual(opening.calls.filter(({ sql }) => sql.includes('INSERT INTO group_booking_events'))
    .map(({ params }) => [params[1], params[3], params[4], JSON.parse(params[5]).params]), [
    ['organizer', 2, 'GROUP_UPDATED_INVITATION', { bookingId: 'booking' }],
    ['friend', 2, 'GROUP_UPDATED_INVITATION', { invitationId: 'friend-request' }],
  ]);
  assert.equal(opening.calls.at(-1).sql, 'COMMIT');
});

test('Round 02 organizer responses require a persisted exact-share request', async () => {
  const request = { bookingId: 'booking', customerId: 'organizer', round: 2, response: 'ACCEPTED', amountCents: 100000 };
  const members = people.map((person) => person.status === 'ACCEPTED' ? { ...person, status: 'PENDING' } : person);
  const stale = fixture({ phase: 'INVITING', members });
  await assert.rejects(respondTwoRound(request, stale.executor), { statusCode: 409 });
  assert.equal(stale.calls.at(-1).sql, 'ROLLBACK');

  const current = fixture({ phase: 'INVITING', members, requestedCents: 100000 });
  assert.deepEqual(await respondTwoRound(request, current.executor), { phase: 'INVITING' });
  const consent = current.calls.find(({ sql }) => sql.includes('INSERT INTO group_booking_round_authorizations'));
  assert.deepEqual(consent.params, ['organizer-request', 2, 100000]);
  assert.ok(current.calls.every(({ sql }) => !sql.includes('SET ready_at = clock_timestamp()')));
});
