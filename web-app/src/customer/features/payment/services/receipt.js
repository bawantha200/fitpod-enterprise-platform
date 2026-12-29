import api from '../../../../shared/services/api/apiClient';
import { validId } from '../../bookings/models/booking';
import { walletPages } from '../../wallet/services/pages';
import { receiptBooking, matchReceipt } from '../models/receipt';

async function read(path, signal, project) {
  const response = await api.get(path, {
    signal, timeout: 10000, headers: { 'Cache-Control': 'no-cache' },
    transformResponse: [raw => {
      try {
        const body = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return body?.success === true ? project(body.data) : null;
      } catch { return null; }
    }],
  });
  return response.data;
}

export async function loadReceipt(id, signal) {
  if (!validId(id)) return null;
  const booking = await read('/bookings/' + id, signal, row => receiptBooking(row, id));
  if (!booking || signal.aborted) return null;
  const rows = await walletPages(page => page.map(row => ({
    id: row.id, referenceId: row.referenceId, bookingId: row.bookingId, amount: row.amount,
    status: row.status, type: row.type === 'card' ? 'debit' : row.type, createdAt: row.paidAt || row.createdAt,
  })), signal, id);
  return matchReceipt(booking, rows);
}
