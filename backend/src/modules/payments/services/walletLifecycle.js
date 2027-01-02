'use strict';

// Only the disposable qualification suite opts in. There is no production activation switch.
const unavailable = () => Object.assign(new Error('Wallet policy unavailable.'), {
  code: 'WALLET_POLICY_UNAVAILABLE', statusCode: 503,
});
const inactive = () => Object.assign(new Error('Wallet is inactive.'), {
  code: 'WALLET_INACTIVE', statusCode: 409,
});

function enabled() {
  if (process.env.FITPOD_WALLET_LIFECYCLE_TEST !== '1') return false;
  if (process.env.NODE_ENV !== 'test') throw unavailable();
  return true;
}

async function ready(client) {
  try {
    const { rows } = await client.query('SELECT wallet_lab.ready() AS ok');
    if (rows[0]?.ok !== true) throw unavailable();
  } catch { throw unavailable(); }
}

async function lockActive(client, customerId) {
  await ready(client);
  const { rows } = await client.query(
    'SELECT status FROM public.wallets WHERE customer_id=$1 FOR UPDATE', [customerId]);
  if (rows[0]?.status === 'INACTIVE') throw inactive();
  if (rows[0]?.status !== 'ACTIVE') throw unavailable();
}

// Only called after signature verification and identification of an existing TOPUP.
// Persist the observation before attempting settlement, including terminal conflicts.
async function observe(client, { orderId, paymentId, amount, currency }) {
  await ready(client);
  const reference = paymentId ?? '';
  if (typeof reference !== 'string' || reference.length > 255 ||
      typeof amount !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw unavailable();
  const result = await client.query(`INSERT INTO wallet_lab.capture(payment,reported_reference,amount_text,currency)
    SELECT id,$2,$3::numeric(16,2)::text,$4 FROM public.payments
    WHERE merchant_order_id=$1 AND payment_type='TOPUP' AND payment_gateway='PAYHERE'
    ON CONFLICT DO NOTHING`, [orderId, reference, amount, currency]);
  return result.rowCount;
}

async function canSettle(client, orderId, reference) {
  const { rows: [payment] } = await client.query(`SELECT id,status,customer_id,amount,
      paid_at,cancelled_at,gateway_transaction_id FROM public.payments
    WHERE merchant_order_id=$1 AND payment_type='TOPUP' AND payment_gateway='PAYHERE' FOR UPDATE`, [orderId]);
  if (!payment) throw unavailable();
  // A separate statement after locking sees a concurrent winner at READ COMMITTED.
  const { rows } = await client.query(`SELECT c.reported_reference,c.amount_text,c.currency,
    (EXISTS(SELECT FROM public.payments WHERE gateway_transaction_id=$2)
      OR EXISTS(SELECT FROM wallet_lab.capture WHERE payment<>$1 AND reported_reference=$2)) AS used,
    EXISTS(SELECT FROM public.wallet_transactions WHERE payment_id=$1) AS posted,
    EXISTS(SELECT FROM public.wallets WHERE customer_id=$3) AS owned
    FROM wallet_lab.capture c WHERE c.payment=$1`, [payment.id, reference, payment.customer_id]);
  if (!rows.length) throw unavailable();
  const receipt = rows[0];
  return payment.status === 'PENDING' && payment.paid_at === null && payment.cancelled_at === null &&
    payment.gateway_transaction_id === null && rows.length === 1 && receipt.owned && !receipt.used &&
    !receipt.posted && typeof reference === 'string' && /^[a-zA-Z0-9_-]{1,255}$/.test(reference) &&
    receipt.reported_reference === reference && receipt.amount_text === payment.amount && receipt.currency === 'LKR';
}

// The actor comes from the verified Admin principal, never the request body.
async function transition(client, principal, { walletId, status, reason, correlation, expectedCount }) {
  if (!enabled() || principal.user?.role !== 'SUPER_ADMIN' ||
      !['admin.portal.access','admin.portal.full_access','admin.wallets.update']
        .every(code => principal.adminPermissions?.has(code))) {
    throw Object.assign(new Error('Staff access denied'), { statusCode: 403 });
  }
  const { rows } = await client.query(
    'SELECT wallet_lab.transition($1,$2,$3,$4,$5,$6) AS changed',
    [walletId, principal.user.id, status, reason, correlation, expectedCount]);
  return rows[0].changed;
}

module.exports = { enabled, ready, inactive, lockActive, observe, canSettle, transition };
