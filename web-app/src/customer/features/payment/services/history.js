import api from '../../../../shared/services/api/apiClient';
import { HISTORY_LIMIT } from '../../wallet/models/activity';
import { paymentHistory } from '../models/history';

export async function loadPaymentHistory(signal) {
  const { data } = await api.get('/wallet/transactions', {
    signal, timeout: 10000, params: { limit: HISTORY_LIMIT, _fresh: Date.now() },
    transformResponse: [raw => {
      try {
        const body = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return body?.success === true ? paymentHistory(body.data?.transactions) : null;
      } catch { return null; }
    }],
  });
  return data;
}
