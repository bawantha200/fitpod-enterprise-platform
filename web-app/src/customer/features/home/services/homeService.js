import api from '../../../../shared/services/api/apiClient';
import { getWallet, walletBalance } from '../../wallet/services/walletService';

export { loadBookings, loadBooking as loadPass, loadInvitations } from '../../bookings/services/bookingService';

const read = async path => (await api.get(path)).data?.data;

export async function loadBalance() {
  return walletBalance((await getWallet()).data?.data);
}

export async function loadDurations(date, signal, podId) {
  const { data } = await api.get('/bookings/durations', { params: { date, includeOptions: 1, ...(podId ? { podId } : {}) }, signal });
  const options = data?.options;
  if (!options?.selectionKey || !options.today || !options.date || (date && options.date !== date) ||
      !Number.isFinite(Date.parse(options.serverNow)) || !Number.isInteger(options.availabilityIntervalMinutes) ||
      options.availabilityIntervalMinutes <= 0 || !Array.isArray(data.data)) throw Error('Booking options unavailable');
  return { ...options, durations: data.data, received: performance.now() };
}

export const loadBanner = () => read('/banners/active');
export const loadPods = () => read('/pods');
