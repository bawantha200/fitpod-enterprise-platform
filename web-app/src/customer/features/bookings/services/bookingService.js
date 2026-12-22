import api from '../../../../shared/services/api/apiClient';
import { validId, cancellationConfirmed } from '../models/booking';

const path = id => '/bookings/' + encodeURIComponent(id);
const read = async (url, signal) => (await api.get(url, { signal })).data?.data;

export async function loadBookings(signal) {
  const rows = (await read('/bookings/my', signal))?.bookings;
  if (!Array.isArray(rows) || rows.some(row => !validId(row?.id))) throw new Error('Invalid booking list');
  return rows;
}

export const loadInvitations = signal => read('/group-bookings/invitations', signal);

export async function loadBooking(id, signal) {
  if (!validId(id)) throw new Error('Invalid booking ID');
  const booking = await read(path(id), signal);
  if (booking?.id !== id) throw new Error('Booking unavailable');
  if (booking.booking_type === 'SHARED' && !(Date.parse(booking.server_now) >= Date.parse(booking.passcode_valid_from)
    && Date.parse(booking.server_now) < Date.parse(booking.passcode_valid_until))) return { ...booking, access_passcode: null };
  return booking;
}

export async function cancelBooking(id, action) {
  if (!validId(id)) throw new Error('Invalid booking ID');
  const result = (await api.post(path(id) + (action.paid ? '/cancel-paid' : '/cancel'))).data?.data;
  if (!cancellationConfirmed(id, action, result)) throw new Error('Unverified cancellation');
  return result;
}

export async function readGroup(id, signal, invitation = false) {
  if (!validId(id)) throw new Error('Invalid booking ID');
  const group = await read('/group-bookings/' + (invitation ? 'invitations/' : '') + encodeURIComponent(id), signal);
  if (!validId(group?.id) || !group.viewer || (invitation ? group.viewer.invitationId !== id : group.id !== id)) throw new Error('Group details unavailable');
  return group;
}

export async function loadGroup(id, signal) {
  const group = await readGroup(id, signal);
  return { organizer: group.organizer_name, share: group.viewer.splitAmount,
    phase: group.workflow?.phase, status: group.is_expired ? 'EXPIRED' : group.status };
}
