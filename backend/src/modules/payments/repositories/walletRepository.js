// backend/src/repositories/walletRepository.js  (PostgreSQL)
const pool = require('../../../shared/db/db');
const lifecycle = require('../services/walletLifecycle');
const { toCents, toDecimal } = require('../../../shared/money/groupBookingMoney');

// Transaction ownership stays with the booking operation.
const recordBookingDebit = async (client, { walletId, customerId, bookingId, amount, orderId }) => {
  if (lifecycle.enabled()) await lifecycle.lockActive(client, customerId);
  const debit = await client.query(
    `UPDATE wallets SET balance = balance - $2, updated_at = NOW()
      WHERE id = $1 AND $2::numeric > 0 AND balance >= $2 RETURNING balance`, [walletId, amount]
  );
  if (!debit.rows.length) throw new Error('Wallet debit failed.');
  const payment = await client.query(
    `INSERT INTO payments
       (customer_id, booking_id, payment_type, amount, payment_gateway, merchant_order_id, status, paid_at)
     VALUES ($1, $2, 'BOOKING', $3, 'WALLET', $4, 'SUCCESS', NOW()) RETURNING id`,
    [customerId, bookingId, amount, orderId]
  );
  const paymentId = payment.rows[0]?.id;
  if (!paymentId) throw new Error('Booking payment was not recorded.');
  const ledger = await client.query(
    `INSERT INTO wallet_transactions
       (wallet_id, payment_id, amount, transaction_type, reference_id, description)
     VALUES ($1, $2, $3, 'DEDUCTION', $4, $5)`,
    [walletId, paymentId, amount, bookingId, `Pod booking ${bookingId}`]
  );
  if (ledger.rowCount !== 1) throw new Error('Booking wallet deduction was not recorded.');
  return { paymentId, walletBalance: Number(debit.rows[0].balance) };
};

const getBookingWalletEligibility = async (customerIds, thresholdCents, executor = pool) => {
  const gated = lifecycle.enabled();
  if (gated) await lifecycle.ready(executor);
  const result = await executor.query(
    `SELECT customer_id FROM wallets WHERE customer_id = ANY($1::uuid[]) AND balance >= $2${gated ? " AND status='ACTIVE'" : ''}`,
    [customerIds, toDecimal(thresholdCents)]
  );
  return new Set(result.rows.map((row) => row.customer_id));
};

const getExactBookingWalletEligibility = async (shares, executor = pool) => {
  const gated = lifecycle.enabled();
  if (gated) await lifecycle.ready(executor);
  const result = await executor.query(
    `SELECT w.customer_id FROM wallets w JOIN unnest($1::uuid[], $2::numeric[]) AS share(id, amount)
        ON share.id = w.customer_id AND w.balance >= share.amount${gated ? " AND w.status='ACTIVE'" : ''}`,
    [shares.map(({ customerId }) => customerId), shares.map(({ amountCents }) => toDecimal(amountCents))]
  );
  return new Set(result.rows.map(({ customer_id }) => customer_id));
};

const settlementError = (message, code) => Object.assign(new Error(message), { code, statusCode: 409 });

const debitGroupBookingWallets = async (client, { bookingId, charges }) => {
  const ids = charges.map((charge) => charge.customerId);
  if (charges.length < 2 || new Set(ids).size !== ids.length || charges.some(({ amountCents, authorizedCents }) =>
    !Number.isSafeInteger(amountCents) || amountCents <= 0 || !Number.isSafeInteger(authorizedCents) || amountCents > authorizedCents)) {
    throw settlementError('Invalid or insufficient group payment authorization.', 'GROUP_AUTHORIZATION');
  }
  const booking = await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
  if (!booking.rows.length) throw settlementError('Group booking was not found.', 'GROUP_PAYMENT_CONFLICT');
  const gated = lifecycle.enabled();
  if (gated) await lifecycle.ready(client);
  const locked = await client.query(
    `SELECT id, customer_id, balance${gated ? ', status' : ''} FROM wallets WHERE customer_id = ANY($1::uuid[])
      ORDER BY customer_id FOR UPDATE`, [ids]
  );
  const wallets = new Map(locked.rows.map((row) => [row.customer_id, row]));
  const orderId = (id) => `GB-${bookingId}-${id}`;
  const previous = await client.query(
    `SELECT p.id, p.customer_id, p.amount, p.merchant_order_id, p.status, p.payment_gateway,
            (SELECT CASE WHEN count(*) = 1 THEN count(*) FILTER (
                       WHERE wt.amount = p.amount AND wt.reference_id = p.booking_id AND w.customer_id = p.customer_id
                     ) ELSE 0 END
               FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
              WHERE wt.payment_id = p.id AND wt.transaction_type = 'DEDUCTION') AS ledger_count
       FROM payments p WHERE p.booking_id = $1 AND p.payment_type = 'BOOKING'`, [bookingId]
  );
  if (previous.rows.length) {
    const byCustomer = new Map(previous.rows.map((row) => [row.customer_id, row]));
    const isReplay = previous.rows.length === charges.length && charges.every(({ customerId, amountCents }) => {
      const payment = byCustomer.get(customerId);
      return payment?.merchant_order_id === orderId(customerId) && payment.status === 'SUCCESS'
        && payment.payment_gateway === 'WALLET' && toCents(payment.amount) === amountCents && Number(payment.ledger_count) === 1;
    });
    if (!isReplay) throw settlementError('Conflicting group payment records.', 'GROUP_PAYMENT_CONFLICT');
    return charges.map(({ customerId }) => ({ customerId, paymentId: byCustomer.get(customerId).id }));
  }
  if (gated && locked.rows.some(row => row.status !== 'ACTIVE')) throw lifecycle.inactive();
  if (charges.some(({ customerId, amountCents }) => !wallets.has(customerId) || toCents(wallets.get(customerId).balance) < amountCents)) {
    throw settlementError('A required wallet has insufficient funds.', 'GROUP_INSUFFICIENT_FUNDS');
  }
  const payments = [];
  for (const { customerId, amountCents } of charges) {
    const { paymentId } = await recordBookingDebit(client, {
      walletId: wallets.get(customerId).id, customerId, bookingId, amount: toDecimal(amountCents), orderId: orderId(customerId),
    });
    payments.push({ customerId, paymentId });
  }
  return payments;
};

// The cutover renames the existing indexed UUID in place. Never interpolate
// caller input or cache a schema choice across a deployment.
async function requestColumn(db) {
  const { rows: [schema] } = await db.query(
    "SELECT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.payments'::regclass AND attname='request_key' AND NOT attisdropped) AS current_key"
  );
  return schema.current_key ? 'request_key' : 'topup_request_key';
}

// DB status -> app/controller expect karana status
const STATUS_OUT = {
  PENDING: 'pending',
  SUCCESS: 'paid',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

const toTopup = (row) =>
  row && {
    paymentRowId: row.id,
    orderId: row.merchant_order_id,
    customerId: row.customer_id,
    userId: row.user_id, // customer_profiles join eken enne
    amount: Number(row.amount), // NUMERIC string widiyata enawa
    currency: 'LKR', // payments table eke currency column ekak naha
    status: (row.cancelled_at ?? row.topup_cancelled_at) && row.status === 'FAILED' ? 'cancelled' : STATUS_OUT[row.status] ?? 'unknown',
    paymentOutcome: (row.cancelled_at ?? row.topup_cancelled_at) && row.status === 'FAILED'
      ? 'CANCELLED' : require('../services/paymentLifecycle').canonicalStatus(row.status),
    paymentId: row.gateway_transaction_id,
    paidAt: row.paid_at,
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

const findPendingTopup = async (customerId, executor = pool) => {
  const { rows: [pending] } = await executor.query(
    `SELECT * FROM payments WHERE customer_id = $1 AND payment_type = 'TOPUP'
     AND payment_gateway = 'PAYHERE' AND status = 'PENDING'
     ORDER BY created_at DESC, id DESC LIMIT 1`, [customerId]
  );
  return toTopup(pending);
};

const createTopup = async ({ orderId, userId, amount, simpleLan, requestKey }) => {
  const db = require('../../../shared/db/bookingPools').getBookingPool();
  const customerId = await getCustomerId(db, userId);
  if (!customerId) throw Object.assign(new Error('Customer unavailable'), { statusCode: 403 });
  const key = await requestColumn(db);
  const insert = async executor => {
    const inserted = await executor.query(
      `INSERT INTO payments (customer_id, payment_type, amount, payment_gateway, merchant_order_id, status, ${key})
       VALUES ($1, 'TOPUP', $2, 'PAYHERE', $3, 'PENDING', $4)
       ON CONFLICT (customer_id, ${key}) WHERE ${key} IS NOT NULL DO NOTHING
       RETURNING *`, [customerId, amount, orderId, requestKey]);
    // A separate statement sees the committed winner after a concurrent insert.
    const row = inserted.rows[0] || (await executor.query(
      `SELECT * FROM payments WHERE customer_id=$1 AND ${key}=$2 AND payment_type='TOPUP'`,
      [customerId, requestKey])).rows[0];
    if (!row || Number(row.amount) !== amount || row.merchant_order_id.slice(0,3) !== orderId.slice(0,3)) {
      throw Object.assign(new Error('Conflicting top-up request.'), { statusCode:409 });
    }
    return { ...toTopup(row), replayed: !inserted.rows.length };
  };

  const gated = lifecycle.enabled();
  if (!simpleLan && !gated) return insert(db);

  // A lost 201 or two devices submitting together must not launch two checkouts.
  // Customer profiles are read-only for this role, including for row locks.
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    if (simpleLan) await client.query("SELECT pg_advisory_xact_lock(hashtextextended('wallet-topup:' || $1::text, 0))", [customerId]);
    if (gated) await lifecycle.lockActive(client, customerId);
    const pending = simpleLan && await findPendingTopup(customerId, client);
    const topup = pending ? { ...pending, replayed: true } : await insert(client);
    await client.query('COMMIT');
    return topup;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const findTopupByRequest = async (requestKey, userId) => {
  const result = await pool.query(
    `SELECT p.*, cp.user_id FROM payments p JOIN customer_profiles cp ON cp.id=p.customer_id
     WHERE p.payment_type='TOPUP' AND p.${await requestColumn(pool)}=$1 AND cp.user_id=$2`,[requestKey,userId]);
  return toTopup(result.rows[0]) || null;
};

const findTopupByOrderId = async (orderId) => {
  const result = await pool.query(
    `SELECT p.*, cp.user_id
       FROM payments p
       JOIN customer_profiles cp ON cp.id = p.customer_id
      WHERE p.merchant_order_id = $1 AND p.payment_type = 'TOPUP' AND p.payment_gateway='PAYHERE'`,
    [orderId]
  );

  return toTopup(result.rows[0]) || null;
};

const readBalance = async (userId) => {
  const result = await pool.query(
    `SELECT w.balance::text AS balance
       FROM wallets w
       JOIN customer_profiles cp ON cp.id = w.customer_id
      WHERE cp.user_id = $1`,
    [userId]
  );

  return result.rows[0]?.balance;
};

const getBalance = async (userId) => {
  const value = await readBalance(userId);
  return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
};

const getBalanceDecimal = async (userId) => {
  const value = await readBalance(userId);
  if (value === undefined) return '0.00';
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('Wallet balance is invalid.');
  }
  const [whole, fraction = ''] = value.split('.');
  return `${whole.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(2, '0')}`;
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
       SELECT e.*, w.balance - COALESCE(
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
      balanceAfter: row.balance_after == null ? null : Number(row.balance_after),
    };
  });
};

/**
 * PENDING -> SUCCESS ekata marukaranawa AND wallet eka credit karanawa, one transaction ekakin.
 * Palaweni parata { credited: true }, already process wela nam { credited: false }
 * (PayHere notify eka dekak enna puluwan).
 */
async function retainCapture(receipt) {
  const client = await require('../../../shared/db/bookingPools').getBookingPool().connect();
  try { await lifecycle.observe(client, receipt); } finally { client.release(); }
}

async function review(expected, event) {
  const db = require('../../../shared/db/bookingPools').getBookingPool();
  const { rows: [schema] } = await db.query(
    "SELECT to_regprocedure('public.record_payhere_payment_review(text,text,numeric,text)') IS NOT NULL AS ready");
  if (!schema.ready) return 'retry';
  const result = await db.query(
    "SELECT public.record_payhere_payment_review($1,'TOPUP',$2,$3) AS retained",
    [expected.orderId, expected.amount, event]);
  return result.rows[0]?.retained === true ? 'review' : 'retry';
}

// Internal posting primitive. The settlement service supplies the pre-retrieval snapshot.
const markTopupPaid = async ({ orderId, paymentId, amount: reportedAmount, currency, expected }) => {
  const client = await require('../../../shared/db/bookingPools').getBookingPool().connect();

  try {
    const gated = lifecycle.enabled();
    if (gated) await lifecycle.observe(client, { orderId, paymentId, amount: reportedAmount, currency });
    await client.query('BEGIN');
    if (gated && !await lifecycle.canSettle(client, orderId, paymentId)) {
      await client.query('ROLLBACK');
      return { credited: false, receiptRetained: true };
    }

    const { rows: [locked] } = await client.query(
      `SELECT id,customer_id,status,amount,gateway_transaction_id,paid_at
         FROM payments WHERE merchant_order_id=$1 AND payment_type='TOPUP'
         AND payment_gateway='PAYHERE' FOR UPDATE`, [orderId]);
    const reject = async extra => {
      await client.query('ROLLBACK');
      return { credited: false, ...extra };
    };
    if (!locked || !paymentId || !expected || expected.orderId !== orderId ||
        expected.paymentRowId !== locked.id || expected.customerId !== locked.customer_id ||
        expected.amount !== Number(locked.amount) || currency !== 'LKR' ||
        Number(reportedAmount) !== expected.amount ||
        (locked.gateway_transaction_id != null && locked.gateway_transaction_id !== paymentId)) {
      return await reject();
    }
    const { rows: entries } = await client.query(
      `SELECT w.customer_id,t.amount,t.transaction_type FROM wallet_transactions t
       JOIN wallets w ON w.id=t.wallet_id WHERE t.payment_id=$1`, [locked.id]);
    if (locked.status === 'SUCCESS') {
      return await reject({ duplicate: Boolean(locked.paid_at && locked.gateway_transaction_id === paymentId &&
        entries.length === 1 && entries[0].customer_id === locked.customer_id &&
        entries[0].transaction_type === 'TOPUP' && Number(entries[0].amount) === expected.amount) });
    }
    if (entries.length || locked.paid_at || locked.gateway_transaction_id != null) return await reject();
    if (locked.status !== 'PENDING') {
      return await reject({ late: ['FAILED','CANCELLED','EXPIRED'].includes(locked.status) });
    }
    if (expected.status !== 'pending') return await reject();
    // The gateway ID unique constraint arbitrates simultaneous claims across orders.
    const paid = await client.query(
      `UPDATE payments
          SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
        WHERE merchant_order_id = $1
          AND payment_type = 'TOPUP'
          AND payment_gateway = 'PAYHERE'
          AND status = 'PENDING'
        RETURNING id, customer_id, amount`,
      [orderId, paymentId]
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
  const pool = require('../../../shared/db/bookingPools').getBookingPool();
  if (!['failed', 'cancelled'].includes(status)) throw new Error('Unsupported top-up outcome');
  const { rows: [schema] } = await pool.query(
    "SELECT to_regprocedure('public.finish_unsuccessful_topup(text,boolean)') IS NOT NULL AS expanded"
  );
  if (schema.expanded) {
    await pool.query('SELECT public.finish_unsuccessful_topup($1,$2)', [orderId, status === 'cancelled']);
    return;
  }
  // Pre-expansion deployments only. Never fall back after a denied operation.
  if (status === 'failed') {
    await pool.query("UPDATE public.payments SET status='FAILED' WHERE merchant_order_id=$1 AND payment_type='TOPUP' AND payment_gateway='PAYHERE' AND status='PENDING'", [orderId]);
    return;
  }
  await pool.query(
    "UPDATE public.payments SET status='FAILED', topup_cancelled_at=clock_timestamp() " +
    "WHERE merchant_order_id=$1 AND payment_type='TOPUP' AND payment_gateway='PAYHERE' AND status='PENDING'",
    [orderId]
  );
};

module.exports = {
  recordBookingDebit,
  debitGroupBookingWallets,
  getBookingWalletEligibility,
  getExactBookingWalletEligibility,
  createTopup,
  findPendingTopup,
  findTopupByRequest,
  findTopupByOrderId,
  getBalance,
  getBalanceDecimal,
  getTransactions,
  retainCapture,
  review,
  markTopupPaid,
  markTopupStatus,
};
