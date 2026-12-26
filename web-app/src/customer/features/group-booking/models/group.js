import { validId, countdown } from '../../bookings/models/booking.js';

export const groupPath = id => '/customer/bookings/' + id + '/group';
export const inbox = '/customer/invitations';
export const members = group => group.participants.filter(p => ['ACCEPTED','PENDING','PAID'].includes(p.status));
export const terms = (group,p) => group.workflow?.participants?.find(t => t.id === p.invitation_id);
export const self = group => group.participants.find(p => p.customer_id === group.viewer.customerId);
export const settled = group => group?.status === 'CONFIRMED' && group.payment_status === 'COMPLETED'
  && group.workflow?.phase === 'SETTLED' && self(group)?.status === 'PAID';
export const ownerGroups = rows => rows.filter(b => b.booking_type === 'SHARED' && b.is_organizer === true);

export function amountCents(amount) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount));
  const value = m && Number(m[1] + (m[2] || '').padEnd(2,'0'));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function remaining(row,elapsed) {
  const deadline = row.viewer?.deadline || row.group_deadline || row.hold_expires_at;
  const left = Date.parse(deadline) - Date.parse(row.server_now) - elapsed;
  return left > 0 ? left : 0;
}
export function timer(row,elapsed) {
  const left = remaining(row,elapsed);
  return left ? countdown(left) : 'Deadline passed';
}

export function phase(g,elapsed) {
  if (g.status !== 'PENDING') return g.status;
  if (g.is_expired || !remaining(g,elapsed)) return 'Deadline passed';
  if (g.groupState === 'PROCESSING' || g.workflow?.ready_at) return 'Settlement pending';
  if (g.workflow?.phase === 'REVIEW' || g.workflow?.legacy_round_two) return 'Review opening';
  if (g.workflow?.round_number === 2) return 'Revised consent';
  return g.groupState === 'INVITING' ? 'Invitations pending' : g.groupState || g.status;
}

export function permissions(g,elapsed) {
  const v = g.viewer;
  const round = g.workflow?.round_number || 1;
  const v2 = g.workflow?.protocol_version === 2;
  const open = g.status === 'PENDING' && g.payment_status === 'PENDING' && !g.is_expired
    && remaining(g,elapsed) > 0 && !g.workflow?.ready_at && g.groupState !== 'PROCESSING';
  const respond = open && v.actionable === true && v.invitationStatus === 'PENDING'
    && (!g.workflow || (v2 && g.workflow.phase === 'INVITING' && !g.workflow.legacy_round_two))
    && (!v.isOrganizer || (v2 && round === 2));
  const cents = amountCents(v.splitAmount);
  return { round, cents, respond, accept: respond && (!v2 || (v.walletEligible === true && !!cents)),
    cancel: open && v.isOrganizer === true && !g.payhere_order_id,
    remove: open && v.isOrganizer === true && v.canCancelInvitations === true && round === 1 };
}

export function actionRequest(g,action,elapsed) {
  const allowed = permissions(g,elapsed);
  const base = '/group-bookings/' + g.id;
  if (action === 'cancel' && allowed.cancel) return [base + '/cancel'];
  if (validId(action) && allowed.remove && g.participants.some(p => p.invitation_id === action
    && p.customer_id !== g.customer_id && p.status === 'PENDING')) return [base + '/invitations/' + action + '/cancel'];
  if ((action === 'ACCEPTED' && allowed.accept) || (action === 'DECLINED' && allowed.respond)) {
    return [base + '/invitations/respond', { response: action, round: allowed.round,
      ...(action === 'ACCEPTED' && allowed.cents && { amountCents: allowed.cents }) }];
  }
  throw Error('This action is no longer available.');
}

export function creationBody(slot, ids, quote, capacity) {
  if (!quote?.organizerAvailable || !validId(quote.requestKey) || !Number.isSafeInteger(quote.organizerShareCents)
    || quote.organizerShareCents <= 0 || !ids.length || new Set(ids).size !== ids.length
    || ids.length + 1 !== quote.participantCount || !(capacity >= quote.participantCount)
    || !ids.every(id => validId(id) && quote.friends.some(f => f.id === id && f.available === true))) return null;
  const { podId, durationId, startTime } = slot;
  return { podId, durationId, startTime, ...(slot.selectionKey && { selectionKey:slot.selectionKey }), inviteeCustomerProfileIds: ids,
    requestKey:quote.requestKey, amountCents:quote.organizerShareCents };
}
