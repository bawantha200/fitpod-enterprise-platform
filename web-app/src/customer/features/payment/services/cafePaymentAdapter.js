import { cents } from '../models/checkout.js';
import { orderIdValid } from '../models/cafeCheckout.js';

// The only integration switch. Bind authenticated read and submit here after
// contract approval. No endpoint discovery, demo service or browser override.
const transport = null;

const unavailable = { state: 'unavailable' };
const unresolved = { state: 'unresolved' };
const orderStates = ['pending', 'accepted', 'preparing', 'ready', 'completed', 'rejected', 'cancelled'];
const timestamp = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;

function settlement(row, base) {
  const p = row.payment;
  const paidAt = timestamp(p?.paidAt);
  if (row.canPayWallet !== false || !orderIdValid(p?.paymentId) || !orderIdValid(p.walletTransactionId)
    || p.method !== 'WALLET' || p.currency !== 'LKR' || cents(p.amount) !== base.amount
    || paidAt === null) return unavailable;

  const payment = { ...base, paidAt, paymentId: p.paymentId, debitId: p.walletTransactionId };
  const r = row.refund;
  if (row.paymentStatus === 'PAID' && r == null) return { ...payment, state: 'paid' };
  if (row.orderStatus !== 'rejected' || r?.reason !== 'STAFF_REJECTED'
    || r.destination !== 'FITPOD_WALLET' || r.originalPaymentId !== p.paymentId) return unavailable;
  if (row.paymentStatus === 'REFUND_PENDING' && r.status === 'PENDING'
    && r.creditedAt == null && r.walletTransactionId == null) return { ...payment, state: 'refunding' };

  const creditedAt = timestamp(r.creditedAt);
  const credit = cents(r.amount);
  if (row.paymentStatus !== 'REFUNDED' || r.status !== 'CREDITED' || r.currency !== 'LKR'
    || !(credit > 0 && credit <= base.amount) || creditedAt === null || creditedAt < paidAt
    || !orderIdValid(r.refundId) || !orderIdValid(r.walletTransactionId)
    || r.walletTransactionId === p.walletTransactionId) return unavailable;
  return { ...payment, state: 'credited', refundId: r.refundId, creditId: r.walletTransactionId, creditedAt, credit };
}

// Return a projection only. Never copy the response, arbitrary messages or notes.
export function paymentEvidence(body, id, intent) {
  const row = body?.data;
  const amount = cents(row?.totalAmount);
  if (!orderIdValid(id) || body?.success !== true || row?.orderId !== id || !(amount > 0)
    || row.currency !== 'LKR' || row.paymentMethod !== 'wallet'
    || !orderStates.includes(row.orderStatus)) return unavailable;
  const base = { id, amount, orderStatus: row.orderStatus };
  if (['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(row.paymentStatus)) return settlement(row, base);
  if (row.payment != null || row.refund != null) return unavailable;
  if (row.paymentStatus === 'PROCESSING') return unresolved;
  if (intent && (row.intent?.key !== intent || row.intent.outcome !== 'NOT_SETTLED')) return unresolved;
  if (!['UNPAID', 'FAILED', 'CANCELLED'].includes(row.paymentStatus)) return unavailable;
  if (row.canPayWallet === false || ['completed', 'cancelled', 'rejected'].includes(row.orderStatus)
    || row.paymentStatus === 'CANCELLED') return { ...base, state: 'closed' };
  if (row.canPayWallet !== true || !orderIdValid(row.paymentVersion)) return unavailable;
  return { ...base, state: 'eligible', version: row.paymentVersion, failed: row.paymentStatus === 'FAILED' };
}

async function readBalance() {
  const { getWallet } = await import('../../wallet/services/walletService.js');
  return (await getWallet()).data;
}

export function createCafeAdapter(connection) {
  return {
    available: Boolean(connection),
    async snapshot(id, signal, intent, includeWallet = true) {
      if (!connection) return { state: 'disabled' };
      if (!orderIdValid(id)) return { state: 'denied' };
      try {
        const result = await connection.read(id, { signal, intent });
        const order = paymentEvidence(result, id, intent);
        if (order.state !== 'eligible') return order;
        if (!includeWallet) return { state: 'unconfirmed' };
        if (signal.aborted) return unavailable;
        const wallet = await (connection.readBalance ?? readBalance)().catch(() => null);
        const balance = wallet?.success === true && wallet.data?.currency === 'LKR'
          ? cents(wallet.data.balance) : null;
        return { ...order, balance, state: balance === null ? 'balance' : balance < order.amount ? 'short' : 'ready' };
      } catch (error) {
        if ([401, 403, 404].includes(error?.response?.status)) return { state: 'denied' };
        return intent ? unresolved : unavailable;
      }
    },
    async submit(order, key, signal) {
      if (!connection || order?.state !== 'ready' || !orderIdValid(order.id)
        || !orderIdValid(order.version) || !orderIdValid(key)) throw new Error('Payment unavailable');
      // A POST response is never settlement evidence. Never retry this write.
      await connection.submit(order.id, { idempotencyKey: key, paymentVersion: order.version }, signal);
    },
  };
}

export default createCafeAdapter(transport);
