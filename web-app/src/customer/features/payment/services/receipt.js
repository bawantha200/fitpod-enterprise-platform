import api from '../../../../shared/services/api/apiClient';
import { validId } from '../../bookings/models/booking';
import { HISTORY_LIMIT } from '../../wallet/models/activity';
import { receiptBooking, matchReceipt } from '../models/receipt';

async function read(path, signal, project) {
  const response = await api.get(path, {
    signal, params: { _fresh: Date.now() },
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
  return read('/wallet/transactions?limit=' + HISTORY_LIMIT, signal,
    data => matchReceipt(booking, data?.transactions));
}
