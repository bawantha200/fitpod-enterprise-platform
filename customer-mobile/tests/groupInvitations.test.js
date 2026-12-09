const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createInvitationPolling, invitationStatus, isPendingInvitation, organizerShare, remainingGroupHold, searchBookingFriends,
  toggleBookingFriend, updateReceivedInvitation,
} = require('../src/utils/groupInvitations.js');

test('opening the same hold two minutes later shows only the remaining three minutes', () => {
  const expiry = '2026-12-05T14:35:00.000Z';
  assert.equal(remainingGroupHold(expiry, Date.parse('2026-12-05T14:30:00.000Z')), '05:00');
  assert.equal(remainingGroupHold(expiry, Date.parse('2026-12-05T14:32:00.000Z')), '03:00');
  assert.equal(remainingGroupHold(expiry, Date.parse(expiry)), null);
  assert.equal(remainingGroupHold(null, Date.now()), null);
});

test('searches the eligible friend list and selects unique friends within pod capacity', () => {
  const friends = [{ id: 'a', name: 'Nimali Perera' }, { id: 'b', name: 'Arun Silva' }, { id: 'c', name: 'Anne Silva' }];
  assert.deepEqual(searchBookingFriends(friends, '  sILva ').map((friend) => friend.id), ['b', 'c']);
  assert.deepEqual(searchBookingFriends(friends, 'unknown'), []);
  let selected = toggleBookingFriend([], 'b', 2);
  selected = toggleBookingFriend(selected, 'a', 2);
  assert.deepEqual(toggleBookingFriend(selected, 'c', 2), ['b', 'a']);
  assert.deepEqual(toggleBookingFriend(selected, 'b', 2), ['a']);
});

test('preview gives the organizer the same remainder cent as the backend split', () => {
  assert.equal(organizerShare(100, 3), 33.34);
  assert.equal(organizerShare('1200.50', 2), 600.25);
  assert.equal(organizerShare(undefined, 3), null);
});

test('pending card count excludes expired, cancelled, and answered invitations', () => {
  const now = Date.parse('2026-12-05T10:00:00Z');
  const pending = {
    booking_id: 'one', booking_status: 'PENDING', invitation_status: 'PENDING',
    hold_expires_at: '2026-12-05T10:01:00Z', actionable: true,
  };
  const expired = { ...pending, booking_id: 'two', hold_expires_at: '2026-12-05T10:00:00Z' };
  const cancelled = { ...pending, booking_id: 'three', booking_status: 'CANCELLED', actionable: false };
  const rows = [pending, expired, cancelled];
  const count = (items) => items.filter((item) => isPendingInvitation(item, now)).length;
  assert.equal(count(rows), 1);
  assert.equal(invitationStatus(expired, now), 'EXPIRED');
  assert.equal(invitationStatus(cancelled, now), 'CANCELLED');
  for (const [response, groupState] of [['ACCEPTED', 'READY_FOR_PAYMENT'], ['DECLINED', 'CANCELLED']]) {
    const updated = updateReceivedInvitation(rows, { bookingId: 'one', response, groupState });
    assert.equal(count(updated), 0);
    assert.equal(invitationStatus(updated[0], now), response);
    assert.equal(updated[1], expired);
    assert.equal(updated[2], cancelled);
  }
});

test('a delayed initial response cannot hide a refreshed booking review request', () => {
  const now = Date.parse('2026-12-05T10:00:00Z');
  const review = { booking_id: 'one', group_round: 2, invitation_status: 'PENDING', actionable: true, group_deadline: '2026-12-05T10:01:00Z' };
  const [refreshed] = updateReceivedInvitation([review], { bookingId: 'one', round: 1, response: 'ACCEPTED' });
  assert.equal(refreshed, review);
  assert.equal(isPendingInvitation(refreshed, now), true);
  assert.equal(updateReceivedInvitation([review], { bookingId: 'one', round: 2, response: 'ACCEPTED' })[0].actionable, false);
});

test('foreground polling serializes refreshes and clears timers and requests when paused', async () => {
  const scheduled = new Map();
  let timerId = 0;
  const timers = {
    setTimeout(callback, delay) { const id = ++timerId; scheduled.set(id, { callback, delay }); return id; },
    clearTimeout(id) { scheduled.delete(id); },
  };
  const calls = [];
  const polling = createInvitationPolling((signal) => new Promise((finish) => calls.push({ signal, finish })), 15000, timers);
  const first = polling.resume();
  const afterResponse = polling.refresh(true);
  assert.equal(polling.refresh(), first);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  calls[0].finish();
  await first;
  await Promise.resolve();
  assert.equal(calls.length, 2);
  assert.equal(scheduled.size, 0);
  polling.pause();
  assert.equal(calls[1].signal.aborted, true);
  calls[1].finish();
  await afterResponse;
  assert.equal(scheduled.size, 0);
  await polling.refresh();
  assert.equal(calls.length, 2);

  const resumed = polling.resume();
  await Promise.resolve();
  calls[2].finish();
  await resumed;
  assert.deepEqual([...scheduled.values()].map((timer) => timer.delay), [15000]);
  polling.pause();
  assert.equal(scheduled.size, 0);
});
