// backend/src/repositories/walletRepository.js  (PostgreSQL)
const pool = require('../config/db');

// Controller eken enne 'paid' / 'failed' / 'cancelled' wage lowercase ewa.
// DB CHECK constraint ekata allow wenne PENDING / SUCCESS / FAILED witharai.
const STATUS_MAP = {
  pending: 'PENDING',
  paid: 'SUCCESS',
  success: 'SUCCESS',
  failed: 'FAILED',
  cancelled: 'FAILED',
  canceled: 'FAILED',
  charged_back: 'FAILED',
};

// DB status -> app/controller expect karana status
const STATUS_OUT = {
  PENDING: 'pending',
  SUCCESS: 'paid',
  FAILED: 'failed',
};

const toTopup = (row) =>
  row && {
    orderId: row.merchant_order_id,
    customerId: row.customer_id,
    userId: row.user_id, // customer_profiles join eken enne
    amount: Number(row.amount), // NUMERIC string widiyata enawa
    currency: 'LKR', // payments table eke currency column ekak naha
    status: STATUS_OUT[row.status] || String(row.status).toLowerCase(),
    paymentId: row.gateway_transaction_id,
    createdAt: row.created_at,
  };

// userId = users.id. customer_profiles.id eka hoyaganna.
const getCustomerId = async (client, userId) => {
  const r = await client.query(
    'SELECT id FROM customer_profiles WHERE user_id = $1',
    [userId]
  );
  return r.rows[0]?.id || null;
};

const createTopup = async ({ orderId, userId, amount }) => {
  const customerId = await getCustomerId(pool, userId);
  if (!customerId) throw new Error('Customer profile not found');

  const result = await pool.query(
    `INSERT INTO payments
       (customer_id, payment_type, amount, payment_gateway, merchant_order_id, status)
     VALUES ($1, 'TOPUP', $2, 'PAYHERE', $3, 'PENDING')
     RETURNING *`,
    [customerId, amount, orderId]
  );

  // INSERT eke user_id naha, so methana add karanawa
  return toTopup({ ...result.rows[0], user_id: userId });
};

const findTopupByOrderId = async (orderId) => {
  const result = await pool.query(
    `SELECT p.*, cp.user_id
       FROM payments p
       JOIN customer_profiles cp ON cp.id = p.customer_id
      WHERE p.merchant_order_id = $1 AND p.payment_type = 'TOPUP'`,
    [orderId]
  );

  return toTopup(result.rows[0]) || null;
};

const getBalance = async (userId) => {
  const result = await pool.query(
    `SELECT w.balance
       FROM wallets w
       JOIN customer_profiles cp ON cp.id = w.customer_id
      WHERE cp.user_id = $1`,
    [userId]
  );

  return result.rows[0] ? Number(result.rows[0].balance) : 0;
};

const getTransactions = async (userId, limit = 20) => {
  const customerId = await getCustomerId(pool, userId);
  if (!customerId) return [];

  const result = await pool.query(
    `WITH entries AS (
       SELECT wt.id::text AS id, wt.amount, wt.transaction_type,
              wt.reference_id::text AS reference_id, wt.description, wt.created_at,
              COALESCE(p.status, 'SUCCESS') AS payment_status, p.booking_id,
              p.merchant_order_id, CASE WHEN UPPER(wt.transaction_type) IN ('TOPUP','CREDIT')
                THEN wt.amount ELSE -wt.amount END AS wallet_delta
         FROM wallet_transactions wt
         JOIN wallets w ON w.id = wt.wallet_id
         LEFT JOIN payments p ON p.id = wt.payment_id
        WHERE w.customer_id = $1
       UNION ALL
       SELECT ('card-' || p.id::text), p.amount, 'CARD_BOOKING', p.booking_id::text,
              'Pod booking ' || p.booking_id::text, COALESCE(p.paid_at, p.created_at),
              p.status, p.booking_id, p.merchant_order_id, 0::numeric
         FROM payments p
        WHERE p.customer_id = $1 AND p.payment_type = 'BOOKING'
          AND p.payment_gateway = 'PAYHERE'
     ), balances AS (
       SELECT e.*, COALESCE(w.balance, 0) - COALESCE(
         SUM(e.wallet_delta) OVER (ORDER BY e.created_at DESC, e.id DESC
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0
       ) AS balance_after
       FROM entries e LEFT JOIN wallets w ON w.customer_id = $1
     )
     SELECT * FROM balances ORDER BY created_at DESC, id DESC LIMIT $2`,
    [customerId, limit]
  );

  return result.rows.map((row) => {
    const amount = Number(row.amount);
    const isCredit = ['TOPUP', 'CREDIT'].includes(String(row.transaction_type).toUpperCase());
    const isCardBooking = row.transaction_type === 'CARD_BOOKING';
    return {
      id: String(row.id),
      type: isCredit ? 'credit' : 'debit',
      title: isCardBooking ? 'Card payment · Pod booking' : row.description || (isCredit ? 'Wallet top-up' : 'Wallet payment'),
      amount,
      status: String(row.payment_status || 'SUCCESS').toLowerCase(),
      referenceId: row.merchant_order_id || row.reference_id,
      bookingId: row.booking_id,
      createdAt: row.created_at,
      balanceAfter: Number(row.balance_after || 0),
    };
  });
};

/**
 * PENDING -> SUCCESS ekata marukaranawa AND wallet eka credit karanawa, one transaction ekakin.
 * Palaweni parata { credited: true }, already process wela nam { credited: false }
 * (PayHere notify eka dekak enna puluwan).
 */
const markTopupPaid = async ({ orderId, paymentId }) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Eka request ekakata witharai PENDING -> SUCCESS karanna puluwan
    const paid = await client.query(
      `UPDATE payments
          SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
        WHERE merchant_order_id = $1
          AND payment_type = 'TOPUP'
          AND status = 'PENDING'
        RETURNING id, customer_id, amount`,
      [orderId, paymentId || null]
    );

    if (paid.rowCount === 0) {
      await client.query('ROLLBACK');
      return { credited: false };
    }

    const { id: payId, customer_id: customerId, amount } = paid.rows[0];

    const wallet = await client.query(
      `INSERT INTO wallets (customer_id, balance)
       VALUES ($1, $2)
       ON CONFLICT (customer_id)
       DO UPDATE SET balance = wallets.balance + EXCLUDED.balance,
                     updated_at = NOW()
       RETURNING id`,
      [customerId, amount]
    );

    await client.query(
      `INSERT INTO wallet_transactions
         (wallet_id, payment_id, amount, transaction_type, reference_id, description)
       VALUES ($1, $2, $3, 'TOPUP', $2, 'Wallet top-up')`,
      [wallet.rows[0].id, payId, amount]
    );

    await client.query('COMMIT');
    return { credited: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const markTopupStatus = async ({ orderId, status }) => {
  const dbStatus = STATUS_MAP[String(status).toLowerCase()] || 'FAILED';

  await pool.query(
    `UPDATE payments SET status = $2
      WHERE merchant_order_id = $1
        AND payment_type = 'TOPUP'
        AND status = 'PENDING'`,
    [orderId, dbStatus]
  );
};

module.exports = {
  createTopup,
  findTopupByOrderId,
  getBalance,
  getTransactions,
  markTopupPaid,
  markTopupStatus,
};
