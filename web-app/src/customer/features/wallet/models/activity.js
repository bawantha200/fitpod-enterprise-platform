export const HISTORY_LIMIT = 100;

export function money(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value.trim())) value = Number(value);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function walletBalance(wallet) {
  return wallet?.currency && wallet.currency !== 'LKR' ? null : money(wallet?.balance);
}

const text = value => typeof value === 'string' ? value.trim() : '';

export function activity(rows) {
  if (!Array.isArray(rows)) return null;
  const result = [];
  const seen = new Set();
  for (const row of rows.slice(0, HISTORY_LIMIT)) {
    const id = text(row?.id);
    if (!id || seen.has(id) || !['credit', 'debit', 'card', 'attempt'].includes(row.type)) return null;
    seen.add(id);
    // The repository prefixes synthetic direct card entries and gives them zero wallet delta.
    const card = row.type === 'card' || id.startsWith('card-');
    const title = text(row.title);
    const status = text(row.status).toLowerCase() || 'unknown';
    const amount = money(row.amount);
    const referenceId = text(row.referenceId);
    const createdAt = Number.isFinite(Date.parse(text(row.createdAt))) ? row.createdAt : null;
    // A cancellation preview or pending entry is not a posted Wallet credit.
    const refund = row.kind === 'refund' || title === 'Booking cancellation refund';
    if (refund && (card || row.type !== 'credit' || status !== 'success'
      || !(amount > 0) || !referenceId || !createdAt)) continue;
    result.push({
      id, method: text(row.method), kind: text(row.kind), cafeOrderId: text(row.cafeOrderId),
      paymentReference: text(row.paymentReference), title: title || 'Wallet transaction',
      type: card ? 'card' : row.type, refund,
      status, referenceId, createdAt, amount,
      bookingId: text(row.bookingId), balanceAfter: money(row.balanceAfter),
    });
  }
  return result;
}

export function filterActivity(rows, { search, type, method, status, from, to }) {
  const query = search.trim().toLowerCase();
  const start = from && new Date(from + 'T00:00:00+05:30').getTime();
  const end = to && new Date(to + 'T23:59:59.999+05:30').getTime();
  return rows.filter(row => {
    if (method && method !== 'all' && row.method !== method) return false;
    if (type === 'cafe' ? !row.cafeOrderId && row.kind !== 'cafe' : type === 'refund' ? !row.refund : type !== 'all' && row.type !== type && row.kind !== type) return false;
    if (status === 'refunded' ? !row.refund : status !== 'all' && row.status !== status) return false;
    if ((from || to) && !row.createdAt) return false;
    const date = Date.parse(row.createdAt);
    if ((from && date < start) || (to && date > end)) return false;
    return [row.title, row.id, row.referenceId, row.bookingId, row.cafeOrderId, row.paymentReference].some(field => (field || '').toLowerCase().includes(query));
  });
}

export function verifiedTopup(data, orderId) {
  if (!orderId || data?.orderId !== orderId || !['paid', 'pending', 'failed', 'cancelled', 'expired'].includes(data.status)) return null;
  const amount = money(data.amount);
  if (data.status === 'paid' && (!(amount > 0) || data.creditConfirmed !== true ||
      data.verification !== 'credited' || !data.transactionId)) return null;
  return { orderId, amount, status: data.status, newBalance: money(data.newBalance) };
}
