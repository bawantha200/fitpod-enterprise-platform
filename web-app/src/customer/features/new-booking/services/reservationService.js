import api from '../../../../shared/services/api/apiClient';
import auth from '../../../../shared/services/auth/authService';
import { loadPods, loadDurations } from '../../home/services/homeService';
import { loadBookings } from '../../bookings/services/bookingService';
import { validId } from '../../bookings/models/booking';
import { indexAvailability, remaining, reservationBody } from '../models/availability';

export async function loadOptions(date, signal, requestedPodId) {
  const pods = await loadPods();
  const eligiblePods = pods.filter(p => validId(p.id) && p.status !== 'MAINTENANCE' && p.isAvailable !== false);
  const selectedPodId = eligiblePods.some(pod => pod.id === requestedPodId) ? requestedPodId : eligiblePods[0]?.id;
  const options = await loadDurations(date, signal, selectedPodId);
  return {
    pods: eligiblePods,
    ...options,
    durations: options.durations.filter(d => validId(d.id) && Number.isInteger(d.durationMinutes) && d.durationMinutes > 0),
  };
}

export async function availability(date, podId, durations, signal, selectionKey) {
  const responses = await Promise.all(durations.map(async d =>
    (await api.get('/bookings/availability', { params: { date, podId, durationId: d.id }, signal })).data.data));
  if (responses.some(row => row.selectionKey !== selectionKey)) throw Error("Booking options changed");
  return indexAvailability(responses, date, podId, durations);
}

// A route change does not cancel a POST already sent to the server.
// Wait for it before recovering this customer's hold on re-entry.
let pending;
export async function recoverHold(signal) {
  if (pending?.token === auth.getToken()) await pending?.request.catch(() => {});
  const rows = await loadBookings(signal);
  return rows.find(row => row.is_organizer === true && remaining(row, 0)) || null;
}

export async function reserve(slot, now) {
  const token = auth.getToken();
  if (!token || pending?.token === token) throw Error('Reservation already in progress');
  const started = performance.now();
  const request = api.post('/bookings', reservationBody(slot, now));
  pending = { request, token };
  try {
    const booking = (await request).data?.data?.booking;
    if (token !== auth.getToken() || !remaining(booking,0) || booking.pod_id !== slot.podId ||
        Date.parse(booking.start_time) !== slot.start || Date.parse(booking.end_time) !== Date.parse(slot.endTime)
        || booking.total_amount == null || !Number.isFinite(Number(booking.total_amount))) throw Error('Unverified hold');
    return { booking, started };
  } finally {
    if (pending?.request === request) pending = null;
  }
}
