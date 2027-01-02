const { coordinateRecovery } = require('../repositories/bookingReadiness');
const { getCustomerProfileId } = require('../repositories/bookingRepository');
const {
  creditCancelledBookingPayments,
  getBookingCancellationRefunds,
  getPaidBookingRefund: findPaidBookingRefund,
} = require('../../payments/index');
const { toCents, toDecimal } = require('../../../shared/money/groupBookingMoney');

const cardRefund = require('../repositories/bookingCardRefundRepository');
const CARD_CANCELLATION_REASON = 'Paid booking cancelled by customer; card refund requested.';

const DEVELOPMENT = 'ISOLATED_DEVELOPMENT';
const CANCELLATION_REASON = 'Paid booking cancelled by customer; FitPod Wallet refund issued.';
const CONFIRMED_AT = `(SELECT bp.created_at FROM booking_passcodes bp WHERE bp.booking_id = b.id)`;
const DEADLINE = `CASE WHEN ${CONFIRMED_AT} IS NOT NULL
  THEN ${CONFIRMED_AT} + CASE
    WHEN to_jsonb(b)->>'paid_cancellation_window_minutes_snapshot' IS NOT NULL
      THEN make_interval(mins => (to_jsonb(b)->>'paid_cancellation_window_minutes_snapshot')::integer)
    WHEN to_jsonb(b)->>'configuration_revision' IS NULL THEN INTERVAL '60 minutes'
    END END`;
const requestError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const fundingConflict = () => requestError(409, 'Original booking payments could not be verified.');
async function rollback(client) {
  if (client.readyForQuery === false) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('Database connection did not become idle after the failed query.')), 2000);
      const finish = (error) => {
        clearTimeout(timer);
        client.removeListener('drain', onDrain);
        client.removeListener('error', onError);
        if (error) reject(error);
        else resolve();
      };
      const onDrain = () => finish();
      const onError = (error) => finish(error);
      client.once('drain', onDrain);
      client.once('error', onError);
    });
  }
  await client.query('ROLLBACK');
}
const publicRefundReceipt = (evidence) => Object.fromEntries(
  Object.entries(evidence).filter(([key]) => key !== 'customer_id' && key !== 'customerId')
);
const isDevelopmentEnabled = (runtime) => runtime?.mode === DEVELOPMENT && process.env.NODE_ENV !== 'production';
const isEnabled = (runtime) => isDevelopmentEnabled(runtime)
  || (runtime?.mode === 'WALLET_REFUND' && runtime.enabled === true
    && runtime.schemaReady === true && Boolean(runtime.executor));

const selectBooking = `SELECT b.id, b.customer_id, b.booking_type, b.status, b.payment_status,
  b.total_amount, b.cancelled_at, b.cancellation_reason,
  ${DEADLINE} AS deadline, t.server_now, t.server_now < ${DEADLINE} AS before_deadline
  FROM bookings b CROSS JOIN (SELECT clock_timestamp() AS server_now) t
  WHERE b.id = $1 AND b.deleted_at IS NULL`;

const isPaidConfirmed = (b) => ['SOLO', 'SHARED'].includes(b.booking_type)
  && b.status === 'CONFIRMED' && b.payment_status === 'COMPLETED';

function identifyFunding(booking, payments, paidCustomers) {
  if (payments.some((p) => p.payment_gateway === 'PAYHERE' && p.status === 'PENDING')) {
    throw requestError(409, 'A PayHere payment is still being verified.');
  }

  const successful = payments.filter((p) => p.status === 'SUCCESS');
  const funding = successful.filter((p) => p.payment_gateway !== 'PAYHERE' || p.confirmed_with_pass);
  const payHere = funding.filter((p) => p.payment_gateway === 'PAYHERE');
  const payers = new Set(funding.map((p) => p.customer_id));
  if (!payers.has(booking.customer_id) || payers.size !== funding.length
      || (booking.booking_type === 'SOLO' && funding.length !== 1)
      || (payHere.length && funding.length !== 1)
      || (!payHere.length && booking.booking_type === 'SHARED'
        && (payers.size < 2 || paidCustomers.length !== payers.size || !paidCustomers.every((id) => payers.has(id))))
      || funding.some((p) => !p.paid_at || (p.payment_gateway === 'PAYHERE'
        ? !p.gateway_transaction_id : p.payment_gateway !== 'WALLET' || Number(p.debit_count) !== 1))) {
    throw fundingConflict();
  }

  let amounts;
  let totalAmount;
  try {
    amounts = funding.map((p) => toCents(p.amount));
    totalAmount = toCents(booking.total_amount);
  } catch {
    throw fundingConflict();
  }
  const totalFunded = amounts.reduce((total, cents) => total + cents, 0);
  if (!Number.isSafeInteger(totalFunded) || amounts.includes(0) || totalFunded !== totalAmount) throw fundingConflict();

  return funding.map((p, index) => ({
    paymentId: p.id,
    customerId: p.customer_id,
    amount: toDecimal(amounts[index]),
    currency: 'LKR',
    originalPaymentMethod: p.payment_gateway,
  }));
}

async function loadFunding(client, booking) {
  // Booking payment writers serialize on the booking. Funding is read under that lock.
  const { rows: payments } = await client.query(`
    SELECT p.id, p.customer_id, p.amount, p.payment_gateway, p.status, p.paid_at, p.gateway_transaction_id,
      (p.paid_at = b.updated_at AND EXISTS (
        SELECT 1 FROM booking_passcodes bp WHERE bp.booking_id = b.id AND bp.created_at = p.paid_at
      )) AS confirmed_with_pass,
      (SELECT CASE WHEN count(*) = 1 THEN count(*) FILTER (
        WHERE wt.amount = p.amount AND wt.reference_id = p.booking_id AND w.customer_id = p.customer_id
      ) ELSE 0 END
      FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
      WHERE wt.payment_id = p.id AND wt.transaction_type = 'DEDUCTION') AS debit_count
    FROM payments p JOIN bookings b ON b.id = p.booking_id
    WHERE p.booking_id = $1 AND p.payment_type = 'BOOKING' ORDER BY p.id`, [booking.id]);
  const paidCustomers = booking.booking_type === 'SHARED'
    ? (await client.query(`SELECT customer_id FROM booking_participants
        WHERE booking_id = $1 AND status = 'PAID' ORDER BY customer_id`, [booking.id])).rows.map((row) => row.customer_id)
    : [];
  return identifyFunding(booking, payments, paidCustomers);
}

async function getPaidCancellationPreview(bookingId, customerId, runtime) {
  if (!isEnabled(runtime)) return null;
  const client = await runtime.executor.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [booking] } = await client.query(selectBooking, [bookingId]);
    if (!booking || booking.customer_id !== customerId || !isPaidConfirmed(booking) || !booking.before_deadline) {
      return null;
    }
    const funding = await loadFunding(client, booking);
    const { rows: [clock] } = await client.query(selectBooking, [bookingId]);
    if (!clock.before_deadline) return null;
    const viewerPayment = funding.find((p) => p.customerId === customerId);
    const isCard = viewerPayment.originalPaymentMethod === 'PAYHERE';
    if (isCard && !await cardRefund.available(client, true)) return null;
    return {
      deadline: booking.deadline,
      server_now: clock.server_now,
      expected_refund: { amount: viewerPayment.amount, currency: viewerPayment.currency, destination: isCard ? cardRefund.destination : 'FITPOD_WALLET' },
      refund_processing: isCard ? 'CARD_REFUND_ON_CONFIRM' : 'WALLET_CREDIT_ON_CONFIRM',
    };
  } catch (error) {
    if (error.statusCode === 409) return null;
    throw error;
  } finally {
    let rollbackError;
    try { await client.query('ROLLBACK'); } catch (error) { rollbackError = error; }
    client.release(rollbackError);
  }
}

async function getPaidBookingRefund(bookingId, customerId, runtime) {
  if (!isEnabled(runtime) || !bookingId || !customerId) return null;
  const evidence = await findPaidBookingRefund(runtime.executor, bookingId, customerId);
  return evidence ? publicRefundReceipt(evidence) : cardRefund.read(runtime.executor, bookingId, customerId);
}

async function cancelPaidBooking(bookingId, userId, runtime) {
  if (!isEnabled(runtime)) throw requestError(503, 'Paid booking cancellation is currently unavailable.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(bookingId)) throw requestError(400, 'Invalid booking ID.');
  const client = await runtime.executor.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '2s'");
    await client.query("SET LOCAL statement_timeout = '5s'");
    await coordinateRecovery(client);
    const customerId = await getCustomerProfileId(userId, client);
    if (!customerId) throw requestError(404, 'Booking not found.');
    // Filter by owner before taking the pod lock, matching reservation and Group settlement order.
    const pod = await client.query(`SELECT p.id FROM pods p JOIN bookings b ON b.pod_id = p.id
      WHERE b.id = $1 AND b.customer_id = $2 AND b.deleted_at IS NULL FOR UPDATE OF p`, [bookingId, customerId]);
    if (!pod.rowCount) throw requestError(404, 'Booking not found.');
    const { rows: [locked] } = await client.query(
      'SELECT id FROM bookings WHERE id = $1 AND pod_id = $2 FOR UPDATE', [bookingId, pod.rows[0].id]
    );
    if (!locked) throw requestError(404, 'Booking not found.');
    const { rows: [booking] } = await client.query(selectBooking, [bookingId]);
    if (!booking || booking.customer_id !== customerId) throw requestError(404, 'Booking not found.');

    let cancelledAt = booking.cancelled_at;
    const alreadyCancelled = booking.status === 'CANCELLED' && booking.payment_status === 'COMPLETED'
      && [CANCELLATION_REASON, CARD_CANCELLATION_REASON].includes(booking.cancellation_reason) && Boolean(cancelledAt);
    let refunds;
    if (!alreadyCancelled) {
      if (!isPaidConfirmed(booking)) throw requestError(409, 'Only a confirmed, paid booking can be cancelled.');
      if (!booking.before_deadline) throw requestError(409, 'The booking cancellation deadline has passed.');
      await client.query('SELECT booking_id FROM booking_passcodes WHERE booking_id = $1 FOR UPDATE', [bookingId]);
      const funding = await loadFunding(client, booking);
      const card = funding.find(entry => entry.originalPaymentMethod === 'PAYHERE');
      if (card && !await cardRefund.available(client, true)) {
        throw requestError(503, 'Original payment method refunds are currently unavailable.');
      }
      const { rows: [cancelled] } = await client.query(`
        WITH decision AS MATERIALIZED (SELECT clock_timestamp() AS cancelled_at)
        UPDATE bookings b SET status = 'CANCELLED', cancelled_at = decision.cancelled_at,
          cancellation_reason = $3, updated_at = decision.cancelled_at
        FROM decision WHERE b.id = $1 AND b.customer_id = $2 AND b.deleted_at IS NULL
          AND b.status = 'CONFIRMED' AND b.payment_status = 'COMPLETED' AND decision.cancelled_at < ${DEADLINE}
        RETURNING b.cancelled_at`, [bookingId, customerId, card ? CARD_CANCELLATION_REASON : CANCELLATION_REASON]);
      if (!cancelled) throw requestError(409, 'The booking cancellation deadline has passed.');
      cancelledAt = cancelled.cancelled_at;
      await client.query("UPDATE booking_passcodes SET status = 'REVOKED' WHERE booking_id = $1 AND status <> 'REVOKED'", [bookingId]);
      await require('../access/isolatedIntegration').cancelled(client, bookingId);
      refunds = card ? [{ ...await cardRefund.request(client, bookingId, card), customer_id: card.customerId }]
        : await creditCancelledBookingPayments({ client, bookingId, funding });
    } else {
      if (booking.cancellation_reason === CARD_CANCELLATION_REASON) {
        const saved = await cardRefund.read(client, bookingId, customerId);
        if (!saved) throw fundingConflict();
        refunds = [{ ...saved, customer_id: customerId }];
      } else {
        refunds = await getBookingCancellationRefunds(client, bookingId, booking);
      }
    }
    const refund = refunds.find((entry) => entry.customer_id === customerId || entry.customerId === customerId)
      || await findPaidBookingRefund(client, bookingId, customerId);
    if (!refund) throw fundingConflict();
    if (!refund.id) throw fundingConflict();
    const receipt = publicRefundReceipt(refund);
    await client.query('COMMIT');
    return {
      booking_id: bookingId,
      status: 'CANCELLED',
      payment_status: 'COMPLETED',
      cancelled_at: cancelledAt,
      already_cancelled: alreadyCancelled,
      refund_processing: receipt.destination === cardRefund.destination ? receipt.status : 'CREDITED',
      refund: receipt,
    };
  } catch (error) {
    try { await rollback(client); } catch (failure) { rollbackError = failure; }
    if (['55P03', '40P01'].includes(error.code)) {
      throw requestError(409, 'The booking is being updated. Please try again.');
    }
    throw error;
  } finally {
    client.release(rollbackError);
  }
}

module.exports = { getPaidCancellationPreview, getPaidBookingRefund, cancelPaidBooking, identifyFunding };
