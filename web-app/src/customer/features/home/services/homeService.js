import api from '../../../../shared/services/api/apiClient';
import { getWallet, walletBalance } from '../../wallet/services/walletService';

export { loadBookings, loadBooking as loadPass, loadInvitations } from '../../bookings/services/bookingService';

const read = async path => (await api.get(path)).data?.data;

export async function loadBalance() {
  return walletBalance((await getWallet()).data?.data);
}

export const loadDurations = () => read('/bookings/durations');

export const loadBanner = () => read('/banners/active');
export const loadPods = () => read('/pods');
