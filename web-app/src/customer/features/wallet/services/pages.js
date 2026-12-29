import api from '../../../../shared/services/api/apiClient';
import { HISTORY_LIMIT } from '../models/activity';

// Project each page before retaining it. Preserve the server's opaque keyset cursor.
export async function walletPages(project, signal, search = '', all = true) {
  const rows = [];
  const seen = new Set();
  let cursor;
  do {
    const { data } = await api.get('/wallet/transactions', {
      signal, timeout: 10000, params: { page: 1, limit: HISTORY_LIMIT, cursor, search },
    });
    if (data?.success !== true || !Array.isArray(data.data?.transactions)) throw new Error('Activity unavailable');
    const projected = project(data.data.transactions);
    if (!projected) throw new Error('Invalid activity');
    rows.push(...projected);
    cursor = data.data.nextCursor;
    if (cursor && (typeof cursor !== 'string' || seen.has(cursor))) throw new Error('Invalid activity cursor');
    seen.add(cursor);
  } while (all && cursor && !signal?.aborted);
  return rows;
}
