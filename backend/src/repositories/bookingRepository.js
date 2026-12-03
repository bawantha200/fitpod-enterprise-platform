const pool = require('../config/db');
const crypto = require('crypto');
const { hashPasscode, encryptPasscode, decryptPasscode } = require('../utils/passcodeCrypto');

const HOLD_DURATION_MINUTES = 5;
const CLEANING_BUFFER_MINUTES = 15;

// Get the active gym pod
const getActivePod = async () => {
  const result = await pool.query(
    `SELECT id, name, location, status, tuya_device_id
       FROM pods
      WHERE deleted_at IS NULL
        AND status != 'MAINTENANCE'
      ORDER BY created_at ASC
      LIMIT 1`
  );

  return result.rows[0] || null;
};

// Find customer profile using users.id
const getCustomerProfileId = async (userId) => {
  const result = await pool.query(
    `SELECT id
       FROM customer_profiles
      WHERE user_id = $1`,
    [userId]
  );

  return result.rows[0]?.id || null;
};

// Get the active default pricing rule
const getDefaultPricingRule = async () => {
  const result = await pool.query(
    `SELECT id,
            rule_name,
            start_time,
            end_time,
            price_per_hour,
            is_default,
            is_active
       FROM booking_pricing_rules
      WHERE is_default = TRUE
        AND is_active = TRUE
      LIMIT 1`
  );

  return result.rows[0] || null;
};

// Get an applicable pricing rule for a specific time
const getPricingRuleForTime = async (startTime) => {
  const result = await pool.query(
    `SELECT id,
            rule_name,
            start_time,
            end_time,
            price_per_hour,
            is_default,
            is_active
       FROM booking_pricing_rules
      WHERE is_active = TRUE
        AND (
          is_default = TRUE
          OR (
            start_time IS NOT NULL
            AND end_time IS NOT NULL
            AND (
              CASE
                WHEN start_time < end_time
                  THEN ($1::timestamptz AT TIME ZONE 'Asia/Colombo')::time >= start_time
                   AND ($1::timestamptz AT TIME ZONE 'Asia/Colombo')::time < end_time
                ELSE ($1::timestamptz AT TIME ZONE 'Asia/Colombo')::time >= start_time
                  OR ($1::timestamptz AT TIME ZONE 'Asia/Colombo')::time < end_time
              END
            )
          )
        )
      ORDER BY
        CASE WHEN is_default = FALSE THEN 0 ELSE 1 END,
        created_at DESC
      LIMIT 1`,
    [startTime]
  );

  return result.rows[0] || null;
};

// Check whether a pod has an overlapping booking
const hasBookingConflict = async ({
  podId,
  startTime,
  endTime,
}) => {
  const result = await pool.query(
    `SELECT EXISTS (
       SELECT 1
         FROM bookings
        WHERE pod_id = $1
          AND status = 'ACTIVE'
          AND deleted_at IS NULL
          AND (
            hold_expires_at IS NULL
            OR hold_expires_at > NOW()
          )
          AND start_time < $3::timestamptz
                            + ($4 * INTERVAL '1 minute')
          AND end_time > $2::timestamptz
                            - ($4 * INTERVAL '1 minute')
     ) AS conflict`,
    [
      podId,
      startTime,
      endTime,
      CLEANING_BUFFER_MINUTES,
    ]
  );

  return result.rows[0].conflict;
};

// Create a temporary booking hold
const createBookingHold = async ({
  customerId,
  podId,
  bookingType,
  startTime,
  endTime,
  totalAmount,
}) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Lock the pod row to prevent simultaneous booking conflicts
    const pod = await client.query(
      `SELECT id
         FROM pods
        WHERE id = $1
          AND deleted_at IS NULL
          AND status != 'MAINTENANCE'
        FOR UPDATE`,
      [podId]
    );

    if (pod.rowCount === 0) {
      throw new Error('Pod is not available.');
    }

    // Expire old unpaid holds
    await client.query(
        `UPDATE bookings
        SET status = 'EXPIRED',
            updated_at = NOW()
        WHERE pod_id = $1
        AND status = 'ACTIVE'
        AND payment_status = 'PENDING'
        AND deleted_at IS NULL
        AND hold_expires_at <= NOW()`,
      [podId]
    );

    // Check existing bookings including cleaning buffer
    const conflict = await client.query(
      `SELECT EXISTS (
         SELECT 1
           FROM bookings
          WHERE pod_id = $1
            AND status = 'ACTIVE'
            AND deleted_at IS NULL
            AND (
              hold_expires_at IS NULL
              OR hold_expires_at > NOW()
            )
            AND start_time < $3::timestamptz
                              + ($4 * INTERVAL '1 minute')
            AND end_time > $2::timestamptz
                              - ($4 * INTERVAL '1 minute')
       ) AS conflict`,
      [
        podId,
        startTime,
        endTime,
        CLEANING_BUFFER_MINUTES,
      ]
    );

    if (conflict.rows[0].conflict) {
      throw new Error(
        'This time slot is no longer available.'
      );
    }

    // Create temporary booking hold
    const result = await client.query(
      `INSERT INTO bookings (
         customer_id,
         pod_id,
         booking_type,
         start_time,
         end_time,
         hold_expires_at,
         total_amount,
         payment_status,
         status
       )
       VALUES (
         $1, $2, $3, $4, $5,
         NOW() + ($6 * INTERVAL '1 minute'),
         $7, 'PENDING', 'ACTIVE'
       )
       RETURNING *`,
      [
        customerId,
        podId,
        bookingType,
        startTime,
        endTime,
        HOLD_DURATION_MINUTES,
        totalAmount,
      ]
    );

    await client.query('COMMIT');

    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Get booking details
const findBookingById = async (bookingId, userId) => {
  const result = await pool.query(
    `SELECT b.*,
            p.name AS pod_name,
            bp.passcode_ciphertext,
            bp.passcode_iv,
            bp.passcode_auth_tag,
            bp.status AS passcode_status
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
       LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
      WHERE b.id = $1
        AND ($2::uuid IS NULL OR EXISTS (
          SELECT 1 FROM customer_profiles cp
           WHERE cp.id = b.customer_id AND cp.user_id = $2
        ))
        AND b.deleted_at IS NULL`,
    [bookingId, userId || null]
  );

  const row = result.rows[0];
  if (!row) return null;
  return {
    ...row,
    access_passcode: row.passcode_ciphertext
      ? decryptPasscode({
          ciphertext: row.passcode_ciphertext,
          iv: row.passcode_iv,
          authTag: row.passcode_auth_tag,
        })
      : null,
    access_passcode_status: row.passcode_status,
    passcode_mode: 'DEMO_ONLY',
  };
};

const findBookingsByUserId = async (userId) => {
  const result = await pool.query(
    `SELECT b.id, b.pod_id, b.booking_type, b.start_time, b.end_time,
            b.total_amount, b.payment_status, b.status, p.name AS pod_name,
            bp.passcode_ciphertext, bp.passcode_iv, bp.passcode_auth_tag,
            bp.status AS passcode_status
       FROM bookings b
       JOIN customer_profiles cp ON cp.id = b.customer_id
       JOIN pods p ON p.id = b.pod_id
       LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
      WHERE cp.user_id = $1 AND b.deleted_at IS NULL
      ORDER BY b.start_time DESC
      LIMIT 100`,
    [userId]
  );
  return result.rows.map((row) => ({
    ...row,
    access_passcode: row.passcode_ciphertext
      ? decryptPasscode({
          ciphertext: row.passcode_ciphertext,
          iv: row.passcode_iv,
          authTag: row.passcode_auth_tag,
        })
      : null,
    access_passcode_status: row.passcode_status,
    passcode_mode: 'DEMO_ONLY',
  }));
};

const payBookingWithWallet = async ({ bookingId, userId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bookingResult = await client.query(
      `SELECT b.* FROM bookings b
       JOIN customer_profiles cp ON cp.id = b.customer_id
       WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
       FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    if (booking.payment_status !== 'PENDING' || booking.hold_expires_at <= new Date()) {
      throw new Error('Booking hold has expired or is already paid.');
    }

    const walletResult = await client.query(
      `SELECT w.id, w.balance FROM wallets w
       WHERE w.customer_id = $1 FOR UPDATE`,
      [booking.customer_id]
    );
    const wallet = walletResult.rows[0];
    if (!wallet || Number(wallet.balance) < Number(booking.total_amount)) {
      throw new Error('Insufficient wallet balance.');
    }

    const updatedWallet = await client.query(
      `UPDATE wallets SET balance = balance - $2, updated_at = NOW()
       WHERE id = $1 RETURNING balance`,
      [wallet.id, booking.total_amount]
    );
    const payment = await client.query(
      `INSERT INTO payments
         (customer_id, booking_id, payment_type, amount, payment_gateway, merchant_order_id, status, paid_at)
       VALUES ($1, $2, 'BOOKING', $3, 'WALLET', $4, 'SUCCESS', NOW())
       RETURNING id`,
      [booking.customer_id, booking.id, booking.total_amount, `BK-${booking.id}`]
    );
    await client.query(
      `INSERT INTO wallet_transactions
         (wallet_id, payment_id, amount, transaction_type, reference_id, description)
       VALUES ($1, $2, $3, 'DEDUCTION', $4, $5)`,
      [wallet.id, payment.rows[0].id, booking.total_amount, booking.id, `Pod booking ${booking.id}`]
    );

    // Demo code only until Tuya Cloud credentials/device IDs are configured.
    const passcode = String(crypto.randomInt(100000, 1000000));
    const encrypted = encryptPasscode(passcode);
    await client.query(
      `INSERT INTO booking_passcodes
         (booking_id, passcode_hash, passcode_ciphertext, passcode_iv,
          passcode_auth_tag, valid_from, valid_until, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')`,
      [
        booking.id,
        hashPasscode(passcode),
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        booking.start_time,
        booking.end_time,
      ]
    );
    await client.query(
      `UPDATE bookings
          SET payment_status = 'COMPLETED', hold_expires_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [booking.id]
    );
    await client.query('COMMIT');
    return {
      bookingId: booking.id,
      status: 'COMPLETED',
      paymentMethod: 'WALLET',
      amount: Number(booking.total_amount),
      walletBalance: Number(updatedWallet.rows[0].balance),
      passcode,
      passcodeStatus: 'DEMO_ONLY',
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Expire unpaid booking holds
const expireBookingHolds = async () => {
  const result = await pool.query(
    `UPDATE bookings
        SET status = 'EXPIRED', updated_at = NOW()
      WHERE status = 'ACTIVE'
        AND payment_status = 'PENDING'
        AND hold_expires_at IS NOT NULL
        AND hold_expires_at <= NOW()
      RETURNING id`
  );
  return result.rowCount;
};

module.exports = {
  HOLD_DURATION_MINUTES,
  CLEANING_BUFFER_MINUTES,
  getActivePod,
  getCustomerProfileId,
  getDefaultPricingRule,
  getPricingRuleForTime,
  hasBookingConflict,
  createBookingHold,
  findBookingById,
  findBookingsByUserId,
  payBookingWithWallet,
  expireBookingHolds,
};
