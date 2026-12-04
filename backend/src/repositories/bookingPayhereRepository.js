const crypto = require('crypto');
const pool = require('../config/db');
const { hashPasscode, encryptPasscode } = require('../utils/passcodeCrypto');

const createCheckoutOrder = async ({ bookingId, userId, orderId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bookingResult = await client.query(
      `SELECT b.id, b.customer_id, b.total_amount, b.payment_status,
              b.status AS booking_status, b.hold_expires_at,
              u.name, u.email, cp.phone
         FROM bookings b
         JOIN customer_profiles cp ON cp.id = b.customer_id
         JOIN users u ON u.id = cp.user_id
        WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
        FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    if (
      booking.booking_status !== 'ACTIVE' ||
      booking.payment_status !== 'PENDING' ||
      !booking.hold_expires_at ||
      new Date(booking.hold_expires_at) <= new Date()
    ) {
      throw Object.assign(new Error('Booking hold has expired or is already paid.'), { statusCode: 409 });
    }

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

    // Keep the existing booking hold alive while the customer completes checkout.
    await client.query(
      `UPDATE bookings
          SET hold_expires_at = GREATEST(hold_expires_at, clock_timestamp() + INTERVAL '15 minutes'),
              updated_at = NOW()
        WHERE id = $1`,
      [bookingId]
    );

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
  }
};

const getCheckoutStatus = async ({ bookingId, orderId, userId }) => {
  const result = await pool.query(
    `SELECT b.payment_status AS booking_payment_status,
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
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT p.id AS payment_id, p.booking_id, p.amount, p.status AS payment_status,
              b.status AS booking_status, b.payment_status AS booking_payment_status,
              b.start_time, b.end_time, b.hold_expires_at
         FROM payments p
         JOIN bookings b ON b.id = p.booking_id
        WHERE p.merchant_order_id = $1 AND p.payment_type = 'BOOKING'
          AND p.payment_gateway = 'PAYHERE'
        FOR UPDATE OF p, b`,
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
    if (payment.payment_status !== 'PENDING') {
      await client.query('COMMIT');
      return { outcome: 'already_processed' };
    }

    if (Number(statusCode) === 0) {
      await client.query('COMMIT');
      return { outcome: 'pending' };
    }

    if (Number(statusCode) !== 2) {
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
      payment.booking_status !== 'ACTIVE' ||
      payment.booking_payment_status !== 'PENDING' ||
      !payment.hold_expires_at ||
      new Date(payment.hold_expires_at) <= new Date()
    ) {
      await client.query('ROLLBACK');
      return { outcome: 'booking_unavailable' };
    }

    await client.query(
      `UPDATE payments
          SET status = 'SUCCESS', gateway_transaction_id = $2, paid_at = NOW()
        WHERE id = $1 AND status = 'PENDING'`,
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

    await client.query(
      `UPDATE bookings
          SET payment_status = 'COMPLETED', hold_expires_at = NULL, updated_at = NOW()
        WHERE id = $1 AND payment_status = 'PENDING'`,
      [payment.booking_id]
    );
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
