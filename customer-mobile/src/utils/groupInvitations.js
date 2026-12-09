export function searchBookingFriends(friends, query) {
  const search = query.trim().toLowerCase();
  return friends.filter(({ name }) => String(name || '').toLowerCase().includes(search));
}

export function toggleBookingFriend(selected, id, maxInvitees) {
  if (selected.includes(id)) return selected.filter((item) => item !== id);
  return selected.length < maxInvitees ? [...selected, id] : selected;
}

// The existing booking split allocates remainder cents to the organizer first.
export function organizerShare(total, participantCount) {
  const cents = Math.round(Number(total) * 100);
  return Number.isSafeInteger(cents) && cents > 0 && participantCount > 0
    ? Math.ceil(cents / participantCount) / 100 : null;
}

export const isPendingInvitation = (invitation, now) => invitation.actionable === true && invitation.invitation_status === 'PENDING'
  && Date.parse(invitation.group_deadline || invitation.hold_expires_at) > now;

export function remainingGroupHold(expiresAt, serverNow) {
  const milliseconds = Date.parse(expiresAt) - serverNow;
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  const seconds = Math.ceil(milliseconds / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function invitationStatus(invitation, now) {
  if (invitation.booking_status === 'CANCELLED' && invitation.invitation_status !== 'DECLINED') return 'CANCELLED';
  if (invitation.invitation_status === 'PENDING' && (invitation.booking_status === 'EXPIRED'
    || (invitation.booking_status === 'PENDING' && Date.parse(invitation.hold_expires_at) <= now))) return 'EXPIRED';
  return invitation.invitation_status;
}

export const updateReceivedInvitation = (rows, { bookingId, response, round, groupState }) => rows.map((row) => (
  row.booking_id === bookingId && row.group_round === round ? {
    ...row, actionable: false, invitation_status: response,
    booking_status: groupState === 'CANCELLED' ? 'CANCELLED' : row.booking_status,
  } : row
));

export function createInvitationPolling(load, intervalMs = 15000, timers = globalThis) {
  let active = false;
  let timer;
  let inFlight;
  const clearTimer = () => timers.clearTimeout(timer);

  function refresh(fresh = false) {
    if (!active) return Promise.resolve();
    if (inFlight) return fresh === true ? inFlight.promise.then(() => refresh()) : inFlight.promise;
    clearTimer();
    const controller = new AbortController();
    const promise = Promise.resolve().then(() => {
      if (!controller.signal.aborted) return load(controller.signal);
    }).finally(() => {
      inFlight = null;
      if (active) timer = timers.setTimeout(refresh, controller.signal.aborted ? 0 : intervalMs);
    });
    inFlight = { controller, promise };
    return promise;
  }

  return {
    refresh,
    resume() { active = true; return refresh(); },
    pause() { active = false; clearTimer(); inFlight?.controller.abort(); },
  };
}
