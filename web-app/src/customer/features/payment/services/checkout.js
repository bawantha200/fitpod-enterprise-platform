import api from '../../../../shared/services/api/apiClient';
import { validId } from '../../bookings/models/booking';
import { bookingEvidence, listEvidence, cents, combine } from '../models/checkout';

function read(path, signal, project) {
  return api.get(path, {
    signal,
    timeout: 10000, headers: { 'Cache-Control': 'no-cache' },
    transformResponse: [raw => {
      try {
        const body = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return body?.success === true ? project(body.data) : null;
      } catch { return null; }
    }],
  }).then(response => response.data);
}

export async function snapshot(id, signal) {
  if (!validId(id)) return { state: 'denied' };
  const started = performance.now();
  try {
    const booking = await read('/bookings/' + id, signal, row => bookingEvidence(row, id, started));
    if (!booking) return { state: 'unavailable' };
    if (booking.state !== 'hold') return booking;
    const [listing, wallet] = await Promise.all([
      read('/bookings/my', signal, data => listEvidence(data?.bookings, id)),
      read('/wallet', signal, data => data?.currency === 'LKR' ? { balance: cents(data.balance), inactive: data.status === 'INACTIVE' } : null)
        .catch(() => null),
    ]);
    return { ...combine(booking, listing, wallet?.balance ?? null), inactive: wallet?.inactive === true };
  } catch (error) {
    return { state: [401, 403, 404].includes(error.response?.status) ? 'denied' : 'unavailable' };
  }
}

export async function pay(id) {
  if (!validId(id)) throw new Error('Invalid booking');
  // Ignore even a successful response body. Only a fresh customer-scoped read
  // can advance to confirmation, including after an interrupted request.
  await api.post('/bookings/' + id + '/pay-wallet', undefined, { transformResponse: [() => null] });
}
