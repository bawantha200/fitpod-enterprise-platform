const { coordinateRecovery } = require('./bookingReadiness');
const crypto = require('crypto');
const pool = require('../../../shared/db/bookingPools').getBookingPool();
const { hashPasscode, encryptPasscode } = require('../access/passcodeCrypto');
const { requireSandboxPhone } = require('../../payments/services/payhereService');
const { lockContact } = require('./bookingContact');
const { payhereOutcome, canApplyPayhereOutcome } = require('../../payments/services/paymentLifecycle');

const createCheckoutOrder = async ({ bookingId, userId, orderId, simpleLan, web = false, phone }) => {
  const client = await pool.connect();
  let contact;
  try {
    await client.query('BEGIN');
    await coordinateRecovery(client);
    const bookingResult = await client.query(
      `SELECT b.id, b.customer_id, b.total_amount, b.payment_status,
              b.status AS booking_status, b.hold_expires_at,
              b.booking_type,
              (b.hold_expires_at IS NULL OR b.hold_expires_at <= clock_timestamp()) AS hold_expired,
              u.name, cp.phone
         FROM bookings b
         JOIN customer_profiles cp ON cp.id = b.customer_id
         JOIN users u ON u.id = cp.user_id
        WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
        FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    contact = await lockContact(client, pool, booking.customer_id, userId);
    booking.email = contact.email;
    if (web) {
      const contact = String(phone || booking.phone || '').trim().replace(/[ ()-]/g, '');
      if (!/^\+?\d{7,15}$/.test(contact) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.email)) {
        throw Object.assign(new Error('Check your profile email and checkout phone.'), { statusCode: 422 });
      }
      booking.phone = contact;
    }
    if (booking.booking_type === 'SHARED') {
      throw Object.assign(new Error('Group bookings do not support PayHere checkout.'), { statusCode: 409 });
    }
    if (
      booking.booking_status !== 'PENDING' ||
      booking.payment_status !== 'PENDING' ||
      booking.hold_expired
    ) {
      throw Object.assign(new Error('Booking hold has expired or is already paid.'), { statusCode: 409 });
    }

    if (simpleLan) booking.phone = requireSandboxPhone(booking.phone);

    const existingResult = await client.query(
      `SELECT merchant_order_id
         FROM payments
        WHERE booking_id = $1 AND payment_type = 'BOOKING'
          AND payment_gateway = 'PAYHERE' AND status = 'PENDING'
        ORDER BY created_at DESC
        LIMIT 1`,
      [bookingId]
    );
    let checkoutOrderId = existingResult.rows[0]?.merchant_order_id;
    if (simpleLan && checkoutOrderId) {
      await client.query('COMMIT');
      return { bookingId, orderId: checkoutOrderId, status: 'pending' };
    }

    // Never sign a pending order with a second app's secret or open another web checkout.
    if (checkoutOrderId && (web || checkoutOrderId.startsWith('BW-'))) {
      throw Object.assign(new Error('Payment is being verified.'), { statusCode: 409 });
    }
    if (!checkoutOrderId) {
      checkoutOrderId = orderId;
      await client.query(
        `INSERT INTO payments
           (customer_id, booking_id, payment_type, amount, payment_gateway,
            merchant_order_id, status)
         VALUES ($1, $2, 'BOOKING', $3, 'PAYHERE', $4, 'PENDING')`,
        [booking.customer_id, booking.id, booking.total_amount, checkoutOrderId]
      );
    }

    await client.query('COMMIT');
    const [firstName, ...lastNameParts] = String(booking.name || '').trim().split(/\s+/);
    return {
      bookingId: booking.id,
      orderId: checkoutOrderId,
      amount: Number(booking.total_amount),
      email: booking.email,
      firstName: firstName || 'Customer',
      lastName: lastNameParts.join(' ') || '-',
      phone: booking.phone || '',
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await contact?.release();
  }
};

const getCheckoutStatus = async ({ bookingId, orderId, userId }) => {
  const result = await pool.query(
    `SELECT b.payment_status AS booking_payment_status,
            b.status AS booking_status,
            p.status AS payment_status, p.merchant_order_id AS order_id
       FROM bookings b
       JOIN customer_profiles cp ON cp.id = b.customer_id
       JOIN payments p ON p.booking_id = b.id
      WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
        AND p.merchant_order_id = $3 AND p.payment_type = 'BOOKING'
        AND p.payment_gateway = 'PAYHERE'`,
    [bookingId, userId, orderId]
  );
  return result.rows[0] || null;
};

const processNotification = async ({ orderId, amount, currency, statusCode, paymentId }) => {
  const outcome = payhereOutcome(statusCode);
  if (!outcome) return { outcome: 'invalid_outcome' };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await coordinateRecovery(client);
    // The inner row lock runs before the outer payment lock.
    const result = await client.query(
      `SELECT p.id AS payment_id, p.booking_id, p.amount, p.status AS payment_status,
              b.status AS booking_status, b.payment_status AS booking_payment_status,
              b.booking_type,
              (b.booking_type <> 'SHARED' OR (
                EXISTS (SELECT 1 FROM booking_participants bp WHERE bp.booking_id = b.id)
                AND NOT EXISTS (
                  SELECT 1 FROM booking_participants bp
                   WHERE bp.booking_id = b.id AND bp.status IS DISTINCT FROM 'ACCEPTED'
                )
              )) AS group_ready,
              b.start_time, b.end_time, b.hold_expires_at,
              (b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= clock_timestamp()) AS hold_expired
         FROM payments p
         JOIN (SELECT target.* FROM bookings target
               JOIN payments lookup ON lookup.booking_id=target.id
               WHERE lookup.merchant_order_id=$1 AND lookup.payment_type='BOOKING'
                AND lookup.payment_gateway='PAYHERE' FOR UPDATE OF target) b ON b.id=p.booking_id
        WHERE p.merchant_order_id = $1 AND p.payment_type = 'BOOKING'
          AND p.payment_gateway = 'PAYHERE'
        FOR UPDATE OF p`,
      [orderId]
    );
    const payment = result.rows[0];
    if (!payment) {
      await client.query('ROLLBACK');
      return { outcome: 'unknown_order' };
    }
    if (Number(amount) !== Number(payment.amount) || currency !== 'LKR') {
      await client.query('ROLLBACK');
      return { outcome: 'amount_mismatch' };
    }
    if (outcome === 'CHARGEBACK') {
      await client.query("SELECT public.record_payhere_payment_review($1,'BOOKING',$2,'CHARGEBACK')", [orderId, amount]);
      await client.query('COMMIT');
      return { outcome: 'chargeback_review_required' };
    }
    if (!canApplyPayhereOutcome(payment.payment_status, outcome)) {
      await client.query('COMMIT');
      return { outcome: outcome === 'PENDING' ? 'pending' : 'already_processed' };
    }

    if (outcome === 'CANCELLED') {
      await client.query('SELECT public.cancel_payhere_booking_payment($1)', [payment.payment_id]);
      await client.query('COMMIT');
      return { outcome: 'cancelled' };
    }
    if (outcome === 'FAILED') {
      await client.query(
        `UPDATE payments
            SET status = 'FAILED', gateway_transaction_id = $2
          WHERE id = $1 AND status = 'PENDING'`,
        [payment.payment_id, paymentId || null]
      );
      await client.query('COMMIT');
      return { outcome: 'failed' };
    }

    if (
      payment.booking_status !== 'PENDING' ||
      payment.booking_payment_status !== 'PENDING' ||
      !payment.group_ready ||
      payment.hold_expired
    ) {
      // Record verified late money for reconciliation without reviving the booking.
      await client.query(
        `UPDATE payments
            SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
          WHERE id = $1 AND status IN ('PENDING', 'FAILED', 'CANCELLED')`,
        [payment.payment_id, paymentId || null]
      );
      if (payment.booking_status === 'PENDING' && payment.hold_expired) {
        await client.query(
          `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
            WHERE id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'`,
          [payment.booking_id]
        );
      }
      await client.query('COMMIT');
      return { outcome: 'late_payment_reconciliation_required', bookingId: payment.booking_id };
    }

    const confirmation = await client.query(
      `UPDATE bookings
          SET status = 'CONFIRMED', payment_status = 'COMPLETED', hold_expires_at = NULL, updated_at = NOW()
        WHERE id = $1 AND status = 'PENDING' AND payment_status = 'PENDING'
          AND hold_expires_at > clock_timestamp()
        RETURNING id`,
      [payment.booking_id]
    );
    if (confirmation.rowCount === 0) {
      await client.query(
        `UPDATE payments
            SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
          WHERE id = $1 AND status IN ('PENDING', 'FAILED', 'CANCELLED')`,
        [payment.payment_id, paymentId || null]
      );
      await client.query(
        `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
          WHERE id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'
            AND hold_expires_at <= clock_timestamp()`,
        [payment.booking_id]
      );
      await client.query('COMMIT');
      return { outcome: 'late_payment_reconciliation_required', bookingId: payment.booking_id };
    }

    await client.query(
      `UPDATE payments
          SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
        WHERE id = $1 AND status IN ('PENDING', 'FAILED', 'CANCELLED')`,
      [payment.payment_id, paymentId || null]
    );

    const existingPasscode = await client.query(
      'SELECT 1 FROM booking_passcodes WHERE booking_id = $1 LIMIT 1',
      [payment.booking_id]
    );
    if (existingPasscode.rowCount === 0) {
      const passcode = String(crypto.randomInt(100000, 1000000));
      const encrypted = encryptPasscode(passcode);
      await client.query(
        `INSERT INTO booking_passcodes
           (booking_id, passcode_hash, passcode_ciphertext, passcode_iv,
            passcode_auth_tag, valid_from, valid_until, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')`,
        [payment.booking_id, hashPasscode(passcode), encrypted.ciphertext,
          encrypted.iv, encrypted.authTag, payment.start_time, payment.end_time]
      );
    }

    await client.query('COMMIT');
    return { outcome: 'paid', bookingId: payment.booking_id };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports = { createCheckoutOrder, getCheckoutStatus, processNotification };
