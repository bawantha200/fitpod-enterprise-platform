const { toCents, toDecimal } = require('../../../shared/money/groupBookingMoney');

const refundConflict = () => Object.assign(
  new Error('Booking refund records could not be verified.'),
  { statusCode: 409 }
);

const refundDescription = 'Booking cancellation refund';

const refundEvidence = (row) => ({
  id: row.refund_id,
  customer_id: row.customer_id,
  wallet_transaction_id: row.wallet_transaction_id,
  amount: String(row.amount),
  currency: row.currency,
  destination: row.destination,
  credited_at: row.credited_at,
});

function validateFunding(funding, bookingId) {
  if (!Array.isArray(funding) || !funding.length) throw refundConflict();
  const paymentIds = new Set();
  const customerIds = new Set();
  const entries = funding.map((item) => {
    let cents;
    try { cents = toCents(item.amount); } catch { throw refundConflict(); }
    if (!item.paymentId || !item.customerId || !Number.isSafeInteger(cents) || cents <= 0
      || item.currency !== 'LKR' || !['WALLET', 'PAYHERE'].includes(item.originalPaymentMethod)
      || paymentIds.has(item.paymentId) || customerIds.has(item.customerId)) {
      throw refundConflict();
    }
    paymentIds.add(item.paymentId);
    customerIds.add(item.customerId);
    return { ...item, amount: toDecimal(cents), amountCents: cents };
  });
  return { entries, paymentIds: [...paymentIds], customerIds: [...customerIds], bookingId };
}

async function verifyRefundRows(client, bookingId, entries) {
  const { rows } = await client.query(`
    SELECT r.id AS refund_id, r.booking_id, r.original_payment_id, r.customer_id,
      r.wallet_transaction_id, r.amount::text AS amount, r.currency, r.destination,
      r.created_at AS credited_at, p.booking_id AS original_booking_id,
      p.customer_id AS original_customer_id, p.amount::text AS original_amount,
      p.payment_type, p.payment_gateway, p.status AS original_status, wt.wallet_id, wt.amount::text AS ledger_amount,
      wt.transaction_type, wt.reference_id, wt.description, w.customer_id AS wallet_customer_id
    FROM booking_payment_refunds r
    JOIN payments p ON p.id = r.original_payment_id
    JOIN wallet_transactions wt ON wt.id = r.wallet_transaction_id
    JOIN wallets w ON w.id = wt.wallet_id
    WHERE r.booking_id = $1
    ORDER BY r.customer_id, r.original_payment_id
    FOR UPDATE OF r`, [bookingId]);
  const expected = new Map(entries.map((entry) => [entry.paymentId, entry]));
  if (rows.length !== entries.length) throw refundConflict();
  const seen = new Set();
  const totalCents = rows.reduce((total, row) => {
    const entry = expected.get(row.original_payment_id);
    if (!entry || seen.has(row.original_payment_id)
      || row.booking_id !== bookingId || row.original_booking_id !== bookingId
      || row.customer_id !== entry.customerId || row.original_customer_id !== entry.customerId
      || row.wallet_customer_id !== entry.customerId || row.payment_type !== 'BOOKING'
      || row.payment_gateway !== entry.originalPaymentMethod || row.original_status !== 'SUCCESS'
      || toCents(row.amount) !== entry.amountCents
      || toCents(row.original_amount) !== entry.amountCents || toCents(row.ledger_amount) !== entry.amountCents
      || row.currency !== 'LKR' || row.destination !== 'FITPOD_WALLET'
      || row.transaction_type !== 'CREDIT' || row.reference_id !== bookingId
      || row.description !== refundDescription) throw refundConflict();
    seen.add(row.original_payment_id);
    return total + entry.amountCents;
  }, 0);
  if (seen.size !== entries.length || !Number.isSafeInteger(totalCents)) throw refundConflict();
  return rows.map(refundEvidence);
}

async function creditCancelledBookingPayments({ client, bookingId, funding }) {
  const { entries, paymentIds, customerIds } = validateFunding(funding, bookingId);
  const { rows: walletRows } = await client.query(`
    SELECT id, customer_id FROM wallets
    WHERE customer_id = ANY($1::uuid[])
    ORDER BY customer_id FOR UPDATE`, [customerIds]);
  const wallets = new Map(walletRows.map((wallet) => [wallet.customer_id, wallet]));
  if (wallets.size !== customerIds.length) throw refundConflict();

  const { rows: existing } = await client.query(`
    SELECT r.original_payment_id
    FROM booking_payment_refunds r
    WHERE r.original_payment_id = ANY($1::uuid[])
    FOR UPDATE`, [paymentIds]);
  const { rows: orphanedLedger } = await client.query(`
    SELECT wt.id
    FROM wallet_transactions wt
    JOIN wallets w ON w.id = wt.wallet_id
    WHERE wt.reference_id = $1 AND wt.transaction_type = 'CREDIT'
      AND wt.description = $2 AND w.customer_id = ANY($3::uuid[])`,
  [bookingId, refundDescription, customerIds]);
  if (orphanedLedger.length !== existing.length) throw refundConflict();
  if (existing.length) return verifyRefundRows(client, bookingId, entries);

  const created = [];
  for (const entry of entries.slice().sort((a, b) => a.customerId.localeCompare(b.customerId))) {
    const wallet = wallets.get(entry.customerId);
    const walletCredit = await client.query(`
      UPDATE wallets SET balance = balance + $2::numeric, updated_at = clock_timestamp()
      WHERE id = $1 AND customer_id = $3`, [wallet.id, entry.amount, entry.customerId]);
    if (walletCredit.rowCount !== 1) throw refundConflict();
    const { rows: [ledger] } = await client.query(`
      INSERT INTO wallet_transactions
        (wallet_id, payment_id, amount, transaction_type, reference_id, description)
      VALUES ($1, NULL, $2, 'CREDIT', $3, $4)
      RETURNING id`, [wallet.id, entry.amount, bookingId, refundDescription]);
    if (!ledger?.id) throw refundConflict();
    const { rows: [refund] } = await client.query(`
      INSERT INTO booking_payment_refunds
        (booking_id, original_payment_id, customer_id, wallet_transaction_id, amount, currency, destination)
      VALUES ($1, $2, $3, $4, $5, $6, 'FITPOD_WALLET')
      RETURNING id AS refund_id, customer_id, wallet_transaction_id, amount::text AS amount,
        currency, destination, created_at AS credited_at`,
    [bookingId, entry.paymentId, entry.customerId, ledger.id, entry.amount, entry.currency]);
    created.push(refundEvidence(refund));
  }
  return created;
}

async function getBookingCancellationRefunds(client, bookingId, booking) {
  const { rows } = await client.query(`
    SELECT r.id AS refund_id, r.booking_id, r.original_payment_id, r.customer_id,
      r.wallet_transaction_id, r.amount::text AS amount, r.currency, r.destination,
      r.created_at AS credited_at, p.booking_id AS original_booking_id,
      p.customer_id AS original_customer_id, p.amount::text AS original_amount,
      p.payment_type, p.payment_gateway, p.status AS original_status, wt.amount::text AS ledger_amount,
      wt.transaction_type, wt.reference_id, wt.description, w.customer_id AS wallet_customer_id
    FROM booking_payment_refunds r
    JOIN payments p ON p.id = r.original_payment_id
    JOIN wallet_transactions wt ON wt.id = r.wallet_transaction_id
    JOIN wallets w ON w.id = wt.wallet_id
    WHERE r.booking_id = $1
    ORDER BY r.customer_id, r.original_payment_id
    FOR UPDATE OF r`, [bookingId]);
  if (!rows.length) throw refundConflict();

  const payers = new Set();
  let refundedCents = 0;
  for (const row of rows) {
    if (row.booking_id !== bookingId || row.original_booking_id !== bookingId
      || row.customer_id !== row.original_customer_id || row.customer_id !== row.wallet_customer_id
      || row.payment_type !== 'BOOKING' || !['WALLET', 'PAYHERE'].includes(row.payment_gateway)
      || row.original_status !== 'SUCCESS'
      || row.currency !== 'LKR' || row.destination !== 'FITPOD_WALLET'
      || row.transaction_type !== 'CREDIT' || row.reference_id !== bookingId
      || row.description !== refundDescription || payers.has(row.customer_id)) throw refundConflict();
    const amount = toCents(row.amount);
    if (amount <= 0 || toCents(row.original_amount) !== amount || toCents(row.ledger_amount) !== amount) throw refundConflict();
    payers.add(row.customer_id);
    refundedCents += amount;
  }
  if (!payers.has(booking.customer_id) || !Number.isSafeInteger(refundedCents)
    || refundedCents !== toCents(booking.total_amount)) throw refundConflict();
  if (booking.booking_type === 'SOLO' && rows.length !== 1) throw refundConflict();
  if (booking.booking_type === 'SHARED') {
    const payHere = rows.filter((row) => row.payment_gateway === 'PAYHERE');
    if (payHere.length) {
      if (payHere.length !== 1 || rows.length !== 1 || payHere[0].customer_id !== booking.customer_id) throw refundConflict();
    } else {
      const { rows: paidRows } = await client.query(`SELECT customer_id FROM booking_participants
        WHERE booking_id = $1 AND status = 'PAID' ORDER BY customer_id`, [bookingId]);
      const paid = new Set(paidRows.map((row) => row.customer_id));
      if (paid.size !== payers.size || [...paid].some((id) => !payers.has(id))) throw refundConflict();
    }
  }
  return rows.map(refundEvidence);
}

async function getPaidBookingRefund(executor, bookingId, customerId) {
  const { rows } = await executor.query(`
    SELECT r.id AS refund_id, r.booking_id, r.original_payment_id, r.customer_id,
      r.wallet_transaction_id, r.amount::text AS amount, r.currency, r.destination,
      r.created_at AS credited_at, p.booking_id AS original_booking_id,
      p.customer_id AS original_customer_id, p.amount::text AS original_amount,
      p.payment_type, p.payment_gateway, p.status AS original_status, wt.amount::text AS ledger_amount,
      wt.transaction_type, wt.reference_id, wt.description, w.customer_id AS wallet_customer_id,
      b.status AS booking_status, b.payment_status AS booking_payment_status
    FROM booking_payment_refunds r
    JOIN bookings b ON b.id = r.booking_id
    JOIN payments p ON p.id = r.original_payment_id
    JOIN wallet_transactions wt ON wt.id = r.wallet_transaction_id
    JOIN wallets w ON w.id = wt.wallet_id
    WHERE r.booking_id = $1 AND r.customer_id = $2`, [bookingId, customerId]);
  if (!rows.length) return null;
  if (rows.length !== 1) throw refundConflict();
  const row = rows[0];
  const amount = toCents(row.amount);
  if (row.booking_id !== row.original_booking_id || row.customer_id !== row.original_customer_id
    || row.customer_id !== row.wallet_customer_id || row.booking_status !== 'CANCELLED'
    || row.booking_payment_status !== 'COMPLETED' || row.payment_type !== 'BOOKING'
    || !['WALLET', 'PAYHERE'].includes(row.payment_gateway)
    || row.original_status !== 'SUCCESS' || row.transaction_type !== 'CREDIT'
    || row.reference_id !== bookingId || row.description !== refundDescription
    || row.currency !== 'LKR' || row.destination !== 'FITPOD_WALLET'
    || amount <= 0 || toCents(row.original_amount) !== amount || toCents(row.ledger_amount) !== amount) {
    throw refundConflict();
  }
  return refundEvidence(row);
}

module.exports = {
  creditCancelledBookingPayments,
  getBookingCancellationRefunds,
  getPaidBookingRefund,
};
