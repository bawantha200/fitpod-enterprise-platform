const pool = require('../config/db');
const crypto = require('crypto');
const { hashPasscode, encryptPasscode, decryptPasscode } = require('../utils/passcodeCrypto');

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
const getCustomerProfileId = async (userId, executor = pool) => {
  const result = await executor.query(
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
            is_active,
            applicable_days
       FROM booking_pricing_rules
      WHERE is_default = TRUE
        AND is_active = TRUE
      LIMIT 1`
  );

  return result.rows[0] || null;
};

// Get an applicable pricing rule for a specific time
const getPricingRuleForTime = async (startTime) => {
  const settings = await getBookingSettings();

  if (!settings) {
    return null;
  }

  const result = await pool.query(
    `SELECT id,
            rule_name,
            start_time,
            end_time,
            price_per_hour,
            is_default,
            is_active,
            applicable_days
       FROM booking_pricing_rules
      WHERE is_active = TRUE
        AND $2::smallint = ANY(applicable_days)
        AND (
          is_default = TRUE
          OR (
            start_time IS NOT NULL
            AND end_time IS NOT NULL
            AND (
              CASE
                WHEN start_time < end_time
                  THEN ($1::timestamptz AT TIME ZONE $3)::time >= start_time
                   AND ($1::timestamptz AT TIME ZONE $3)::time < end_time
                ELSE ($1::timestamptz AT TIME ZONE $3)::time >= start_time
                  OR ($1::timestamptz AT TIME ZONE $3)::time < end_time
              END
            )
          )
        )
      ORDER BY
        CASE WHEN is_default = FALSE THEN 0 ELSE 1 END,
        created_at DESC
      LIMIT 1`,
    [
      startTime,
      new Date(startTime).getUTCDay(),
      settings.timezone,
    ]
  );

  return result.rows[0] || null;
};

// Check whether a pod has an overlapping booking
// Uses half-open intervals: [startTime, endTime)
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
          AND deleted_at IS NULL
          AND (
            (status = 'CONFIRMED' AND payment_status = 'COMPLETED' AND end_time > clock_timestamp())
            OR (status = 'PENDING' AND hold_expires_at > clock_timestamp())
          )
          AND start_time < $3::timestamptz
          AND end_time > $2::timestamptz
     ) AS conflict`,
    [podId, startTime, endTime]
  );

  return result.rows[0].conflict;
};

// Create a temporary booking hold
// Also saves the pricing breakdown in the same transaction
const createBookingHold = async ({
  customerId,
  podId,
  bookingType,
  startTime,
  validateAndPrice,
}, executorPool = pool) => {
  const client = await executorPool.connect();

  try {
    await client.query('BEGIN');

    // Lock the pod row to prevent simultaneous booking conflicts
    const pod = await client.query(
      `SELECT id, name, status
         FROM pods
        WHERE id = $1
          AND deleted_at IS NULL
          AND status = 'AVAILABLE'
        FOR UPDATE`,
      [podId]
    );

    if (
      pod.rowCount === 0 ||
      String(pod.rows[0].id) !== String(podId) ||
      pod.rows[0].status !== 'AVAILABLE'
    ) {
      const error = new Error('Selected pod is not available.');
      error.statusCode = 409;
      throw error;
    }

    const settings = await getBookingSettings(client);
    if (!settings) {
      const error = new Error('Booking settings have not been configured.');
      error.statusCode = 503;
      throw error;
    }
    const holdDuration = 5;

    const databaseTime = await client.query('SELECT clock_timestamp() AS database_now');
    const calculated = await validateAndPrice({
      executor: client,
      pod: pod.rows[0],
      settings,
      databaseNow: databaseTime.rows[0].database_now,
    });
    const { endTime, totalAmount, pricingSegments } = calculated;
    if (!Array.isArray(pricingSegments) || pricingSegments.length === 0) {
      throw new Error('Booking pricing breakdown is required.');
    }

    // Expire old unpaid holds for this pod
    await client.query(
      `WITH expired AS (
         UPDATE bookings
            SET status = 'EXPIRED', updated_at = NOW()
          WHERE pod_id = $1 AND status = 'PENDING'
            AND payment_status <> 'COMPLETED' AND deleted_at IS NULL
            AND hold_expires_at IS NOT NULL
            AND hold_expires_at <= clock_timestamp()
          RETURNING id
       )
       UPDATE booking_participants bp SET status = 'EXPIRED'
        FROM expired e WHERE bp.booking_id = e.id AND bp.status = 'PENDING'`,
      [podId]
    );

    // Create temporary booking hold
    const bookingResult = await client.query(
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
         clock_timestamp() + ($6 * INTERVAL '1 minute'),
         $7, 'PENDING', 'PENDING'
       )
       RETURNING *`,
      [
        customerId,
        podId,
        bookingType,
        startTime,
        endTime,
        holdDuration,
        totalAmount,
      ]
    );

    const booking = bookingResult.rows[0];

    await insertPricingBreakdowns(booking.id, pricingSegments, client);
    const clockResult = await client.query('SELECT clock_timestamp() AS server_now');

    await client.query('COMMIT');

    return {
      ...booking,
      durationId: calculated.durationId,
      durationLabel: calculated.durationLabel,
      durationMinutes: calculated.durationMinutes,
      pricingSegments,
      server_now: clockResult.rows[0].server_now,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Get booking details
const findBookingById = async (bookingId, customerId) => {
  const result = await pool.query(
    `SELECT b.*, clock_timestamp() AS server_now,
            p.name AS pod_name,
            bp.passcode_ciphertext,
            bp.passcode_iv,
            bp.passcode_auth_tag,
            bp.status AS passcode_status,
            bp.valid_from AS passcode_valid_from,
            bp.valid_until AS passcode_valid_until,
            payment.payment_method,
            payment.payment_date,
            payment.transaction_id
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
       LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
       LEFT JOIN LATERAL (
         SELECT payment_gateway AS payment_method,
                paid_at AS payment_date,
                COALESCE(gateway_transaction_id::text, merchant_order_id, id::text) AS transaction_id
           FROM payments
          WHERE booking_id = b.id AND payment_type = 'BOOKING'
          ORDER BY paid_at DESC NULLS LAST
          LIMIT 1
       ) payment ON TRUE
      WHERE b.id = $1
        AND b.customer_id = $2
        AND b.deleted_at IS NULL`,
    [bookingId, customerId]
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
    passcode_valid_from: row.passcode_valid_from,
    passcode_valid_until: row.passcode_valid_until,
    passcode_mode: 'DEMO_ONLY',
  };
};

const findBookingsByUserId = async (userId) => {
  const result = await pool.query(
    `SELECT b.id, b.pod_id, b.booking_type, b.start_time, b.end_time,
            b.hold_expires_at, clock_timestamp() AS server_now,
            b.total_amount, b.payment_status, b.status, p.name AS pod_name,
            (SELECT pay.merchant_order_id FROM payments pay
              WHERE pay.booking_id = b.id AND pay.payment_type = 'BOOKING'
                AND pay.payment_gateway = 'PAYHERE' AND pay.status = 'PENDING'
              ORDER BY pay.created_at DESC LIMIT 1) AS payhere_order_id
       FROM bookings b
       JOIN customer_profiles cp ON cp.id = b.customer_id
       JOIN pods p ON p.id = b.pod_id
      WHERE cp.user_id = $1 AND b.deleted_at IS NULL
      ORDER BY b.start_time DESC`,
    [userId]
  );
  return result.rows;
};

const payBookingWithWallet = async ({ bookingId, userId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bookingResult = await client.query(
      `SELECT b.*,
              (b.hold_expires_at IS NULL OR b.hold_expires_at <= clock_timestamp()) AS hold_expired
         FROM bookings b
       JOIN customer_profiles cp ON cp.id = b.customer_id
       WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
       FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = bookingResult.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    if (booking.status !== 'PENDING' || booking.payment_status !== 'PENDING' || booking.hold_expired) {
      throw new Error('Booking hold has expired or is already paid.');
    }

    if (booking.booking_type === 'SHARED') {
      const participants = await client.query(
        `SELECT bool_and(status = 'ACCEPTED') AS all_accepted
           FROM booking_participants WHERE booking_id = $1`,
        [bookingId]
      );
      if (participants.rows[0]?.all_accepted !== true) {
        throw Object.assign(new Error('All group participants must accept before payment.'), { statusCode: 409 });
      }
    }

    const pendingPayHere = await client.query(
      `SELECT 1 FROM payments
        WHERE booking_id = $1 AND payment_type = 'BOOKING'
          AND payment_gateway = 'PAYHERE' AND status = 'PENDING'
        LIMIT 1`,
      [bookingId]
    );
    if (pendingPayHere.rowCount > 0) {
      throw Object.assign(new Error('A PayHere payment is still being verified.'), { statusCode: 409 });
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
          SET status = 'CONFIRMED', payment_status = 'COMPLETED', hold_expires_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [booking.id]
    );
    await client.query('COMMIT');
    return {
      bookingId: booking.id,
      status: 'COMPLETED',
      bookingStatus: 'CONFIRMED',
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

const cancelBookingHold = async ({ bookingId, userId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT b.id, b.status, b.payment_status, b.hold_expires_at,
              (b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= clock_timestamp()) AS is_expired
         FROM bookings b
         JOIN customer_profiles cp ON cp.id = b.customer_id
        WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
        FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = result.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    if (booking.status === 'CANCELLED') {
      await client.query('COMMIT');
      return { cancelled: true, alreadyCancelled: true };
    }
    if (booking.status === 'PENDING' && booking.payment_status !== 'COMPLETED' && booking.is_expired) {
      await client.query(
        `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
          WHERE id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'`,
        [bookingId]
      );
      await client.query('COMMIT');
      return { error: 'This booking hold has expired.', statusCode: 410 };
    }
    if (booking.status !== 'PENDING' || booking.payment_status === 'COMPLETED') {
      throw Object.assign(new Error('Only an unpaid active booking can be cancelled.'), { statusCode: 409 });
    }
    const pendingPayHere = await client.query(
      `SELECT 1 FROM payments
        WHERE booking_id = $1 AND payment_type = 'BOOKING'
          AND payment_gateway = 'PAYHERE' AND status = 'PENDING'
        LIMIT 1`,
      [bookingId]
    );
    if (pendingPayHere.rowCount > 0) {
      throw Object.assign(new Error('A PayHere payment is still being verified. Cancellation is unavailable until its status is confirmed.'), { statusCode: 409 });
    }
    await client.query(
      `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW()
        WHERE id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'`,
      [bookingId]
    );
    await client.query('COMMIT');
    return { cancelled: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Expire unpaid booking holds
const expireBookingHolds = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `WITH expired AS (
         UPDATE bookings
            SET status = 'EXPIRED', updated_at = NOW()
          WHERE status = 'PENDING'
            AND payment_status <> 'COMPLETED'
            AND hold_expires_at IS NOT NULL
            AND hold_expires_at <= clock_timestamp()
          RETURNING id
       ), expired_participants AS (
         UPDATE booking_participants bp
            SET status = 'EXPIRED'
           FROM expired e
          WHERE bp.booking_id = e.id AND bp.status = 'PENDING'
          RETURNING bp.id
       )
       SELECT count(*)::int AS expired_count FROM expired`
    );
    await client.query('COMMIT');
    return result.rows[0]?.expired_count || 0;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const completeEndedBookings = async () => {
  const result = await pool.query(
    `UPDATE bookings
        SET status = 'COMPLETED', updated_at = clock_timestamp()
      WHERE status = 'CONFIRMED'
        AND payment_status = 'COMPLETED'
        AND end_time <= clock_timestamp()
      RETURNING id`
  );
  return result.rowCount || 0;
};

const getGroupBookingExpiryMinutes = async (executor = pool) => {
  const result = await executor.query(
    `SELECT group_booking_expiry_minutes
       FROM booking_settings
      WHERE id = 1
      LIMIT 1`
  );
  return result.rows[0]?.group_booking_expiry_minutes ?? null;
};

const insertPricingBreakdowns = async (bookingId, pricingSegments, executor) => {
  for (const segment of pricingSegments) {
    await executor.query(
      `INSERT INTO booking_price_breakdowns (
         booking_id, pricing_rule_id, rule_name_snapshot,
         segment_start_time, segment_end_time, duration_minutes,
         price_per_hour, segment_amount
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [bookingId, segment.ruleId || null, segment.ruleName, segment.startTime,
        segment.endTime, segment.durationMinutes, segment.pricePerHour, segment.amount]
    );
  }
};

const createGroupBooking = async ({
  organizerId,
  inviteeCustomerProfileIds,
  podId,
  startTime,
  validateAndPrice,
}, executorPool = pool) => {
  const client = await executorPool.connect();
  try {
    await client.query('BEGIN');
    const pod = await client.query(
      `SELECT id, name, status FROM pods
        WHERE id = $1 AND deleted_at IS NULL AND status = 'AVAILABLE'
        FOR UPDATE`,
      [podId]
    );
    if (!pod.rowCount || String(pod.rows[0].id) !== String(podId)) {
      const error = new Error('Selected pod is not available.');
      error.statusCode = 409;
      throw error;
    }

    const settings = await getBookingSettings(client);
    const expiryMinutes = Number(await getGroupBookingExpiryMinutes(client));
    if (!settings) {
      const error = new Error('Booking settings have not been configured.');
      error.statusCode = 503;
      throw error;
    }
    if (!Number.isInteger(expiryMinutes) || expiryMinutes <= 0) {
      throw new Error('Invalid group booking expiry configuration.');
    }

    const invitees = await client.query(
      `SELECT cp.id
         FROM customer_profiles cp
         JOIN users u ON u.id = cp.user_id
        WHERE cp.id = ANY($1::uuid[])
          AND u.user_type = 'CUSTOMER'`,
      [inviteeCustomerProfileIds]
    );
    if (invitees.rowCount !== inviteeCustomerProfileIds.length) {
      const error = new Error('One or more invitees are not registered customers.');
      error.statusCode = 400;
      throw error;
    }

    const databaseTime = await client.query('SELECT clock_timestamp() AS database_now');
    const calculated = await validateAndPrice({
      executor: client,
      pod: pod.rows[0],
      settings,
      databaseNow: databaseTime.rows[0].database_now,
    });
    if (!Array.isArray(calculated.pricingSegments) || calculated.pricingSegments.length === 0) {
      throw new Error('Booking pricing breakdown is required.');
    }

    // Expire old holds and their pending invitations in the same transaction.
    await client.query(
      `WITH expired AS (
         UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
         WHERE pod_id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'
            AND deleted_at IS NULL AND hold_expires_at IS NOT NULL
            AND hold_expires_at <= clock_timestamp()
          RETURNING id
       )
       UPDATE booking_participants bp SET status = 'EXPIRED'
        FROM expired e WHERE bp.booking_id = e.id AND bp.status = 'PENDING'`,
      [podId]
    );

    const bookingResult = await client.query(
      `INSERT INTO bookings (
         customer_id, pod_id, booking_type, start_time, end_time,
         hold_expires_at, total_amount, payment_status, status
       ) VALUES ($1, $2, 'SHARED', $3, $4,
         clock_timestamp() + ($5 * INTERVAL '1 minute'), $6, 'PENDING', 'PENDING')
       RETURNING *`,
      [organizerId, podId, startTime, calculated.endTime, expiryMinutes, calculated.totalAmount]
    );
    const booking = bookingResult.rows[0];
    await insertPricingBreakdowns(booking.id, calculated.pricingSegments, client);

    const allParticipants = [organizerId, ...inviteeCustomerProfileIds.slice().sort()];
    const totalCents = Math.round(Number(calculated.totalAmount) * 100);
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
      throw new Error('Calculated group booking total is invalid.');
    }
    const baseCents = Math.floor(totalCents / allParticipants.length);
    const remainder = totalCents % allParticipants.length;
    const participants = allParticipants.map((customerId, index) => ({
      customerId,
      status: index === 0 ? 'ACCEPTED' : 'PENDING',
      splitAmount: (baseCents + (index < remainder ? 1 : 0)) / 100,
    }));
    for (const participant of participants) {
      await client.query(
        `INSERT INTO booking_participants (booking_id, customer_id, split_amount, status)
         VALUES ($1, $2, $3, $4)`,
        [booking.id, participant.customerId, participant.splitAmount, participant.status]
      );
    }

    await client.query('COMMIT');
    return { booking, participants, ...calculated };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const listGroupInvitations = async (customerId) => {
  const result = await pool.query(
    `SELECT b.id AS booking_id, b.start_time, b.end_time, b.total_amount,
            b.hold_expires_at, b.status AS booking_status,
            bp.status AS invitation_status, bp.split_amount,
            p.id AS pod_id, p.name AS pod_name,
            organizer.id AS organizer_id, organizer.name AS organizer_name,
            (b.hold_expires_at <= clock_timestamp()) AS is_expired
       FROM booking_participants bp
       JOIN bookings b ON b.id = bp.booking_id
       JOIN pods p ON p.id = b.pod_id
       JOIN customer_profiles organizer_profile ON organizer_profile.id = b.customer_id
       JOIN users organizer ON organizer.id = organizer_profile.user_id
      WHERE bp.customer_id = $1 AND b.booking_type = 'SHARED'
        AND b.customer_id <> bp.customer_id AND b.deleted_at IS NULL
      ORDER BY b.created_at DESC`,
    [customerId]
  );
  return result.rows;
};

const getGroupBookingDetails = async (bookingId, customerId) => {
  const result = await pool.query(
    `SELECT b.*, p.name AS pod_name,
            (b.hold_expires_at <= clock_timestamp()) AS is_expired,
            organizer.id AS organizer_id, organizer.name AS organizer_name
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
       JOIN customer_profiles organizer_profile ON organizer_profile.id = b.customer_id
       JOIN users organizer ON organizer.id = organizer_profile.user_id
      WHERE b.id = $1 AND b.booking_type = 'SHARED' AND b.deleted_at IS NULL
        AND (b.customer_id = $2 OR EXISTS (
          SELECT 1 FROM booking_participants access
           WHERE access.booking_id = b.id AND access.customer_id = $2
        ))`,
    [bookingId, customerId]
  );
  if (!result.rows[0]) return null;
  const participantResult = await pool.query(
    `SELECT bp.customer_id, bp.split_amount, bp.status, u.name
       FROM booking_participants bp
       JOIN customer_profiles cp ON cp.id = bp.customer_id
       JOIN users u ON u.id = cp.user_id
      WHERE bp.booking_id = $1
      ORDER BY CASE WHEN bp.customer_id = $2 THEN 0 ELSE 1 END, bp.created_at`,
    [bookingId, result.rows[0].customer_id]
  );
  return { ...result.rows[0], participants: participantResult.rows };
};

const respondToGroupInvitation = async ({ bookingId, customerId, response }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bookingResult = await client.query(
      `SELECT id, customer_id, status, payment_status, hold_expires_at,
              (hold_expires_at <= clock_timestamp()) AS is_expired
         FROM bookings WHERE id = $1 AND booking_type = 'SHARED' FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingResult.rows[0];
    if (!booking) {
      await client.query('ROLLBACK');
      return { error: 'Group booking not found.', statusCode: 404 };
    }
    const participantResult = await client.query(
      `SELECT id, status FROM booking_participants
        WHERE booking_id = $1 AND customer_id = $2 FOR UPDATE`,
      [bookingId, customerId]
    );
    const participant = participantResult.rows[0];
    if (!participant || String(booking.customer_id) === String(customerId)) {
      await client.query('ROLLBACK');
      return { error: 'Invitation not found.', statusCode: 404 };
    }
    if (booking.is_expired || booking.status === 'EXPIRED') {
      await client.query(
        `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1 AND status = 'PENDING'`,
        [bookingId]
      );
      await client.query(
        `UPDATE booking_participants SET status = 'EXPIRED'
          WHERE booking_id = $1 AND status = 'PENDING'`,
        [bookingId]
      );
      await client.query('COMMIT');
      return { error: 'This invitation has expired.', statusCode: 410 };
    }
    if (participant.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return { error: 'This invitation has already been responded to.', statusCode: 409 };
    }
    if (booking.status !== 'PENDING' || booking.payment_status !== 'PENDING') {
      await client.query('ROLLBACK');
      return { error: 'This group booking is no longer accepting responses.', statusCode: 409 };
    }
    await client.query(
      'UPDATE booking_participants SET status = $2 WHERE id = $1 AND status = \'PENDING\'',
      [participant.id, response]
    );
    let groupState = 'INVITING';
    if (response === 'DECLINED') {
      groupState = 'CANCELLED';
      await client.query("UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1", [bookingId]);
      await client.query(
        `UPDATE booking_participants SET status = 'EXPIRED'
          WHERE booking_id = $1 AND status = 'PENDING'`,
        [bookingId]
      );
    } else {
      const stateResult = await client.query(
        `SELECT bool_and(status = 'ACCEPTED') AS all_accepted
           FROM booking_participants WHERE booking_id = $1`,
        [bookingId]
      );
      if (stateResult.rows[0]?.all_accepted === true) groupState = 'READY_FOR_PAYMENT';
    }
    await client.query('COMMIT');
    return { responded: true, groupState };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const cancelGroupBooking = async ({ bookingId, organizerId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, status, payment_status,
              (hold_expires_at <= clock_timestamp()) AS is_expired
         FROM bookings
        WHERE id = $1 AND customer_id = $2 AND booking_type = 'SHARED'
        FOR UPDATE`,
      [bookingId, organizerId]
    );
    const booking = result.rows[0];
    if (!booking) {
      await client.query('ROLLBACK');
      return { error: 'Group booking not found.', statusCode: 404 };
    }
    if (
      booking.status === 'EXPIRED' || (
        booking.status === 'PENDING' &&
        booking.payment_status !== 'COMPLETED' &&
        booking.is_expired
      )
    ) {
      await client.query(
        `UPDATE bookings SET status = 'EXPIRED', updated_at = NOW()
          WHERE id = $1 AND status = 'PENDING' AND payment_status <> 'COMPLETED'`,
        [bookingId]
      );
      await client.query(
        `UPDATE booking_participants SET status = 'EXPIRED'
          WHERE booking_id = $1 AND status = 'PENDING'`,
        [bookingId]
      );
      await client.query('COMMIT');
      return { error: 'This group booking has expired.', statusCode: 410 };
    }
    if (booking.status !== 'PENDING' || booking.payment_status === 'COMPLETED') {
      await client.query('ROLLBACK');
      return { error: 'Only an unpaid active group booking can be cancelled.', statusCode: 409 };
    }
    await client.query("UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1", [bookingId]);
    await client.query(
      `UPDATE booking_participants SET status = 'EXPIRED'
        WHERE booking_id = $1 AND status = 'PENDING'`,
      [bookingId]
    );
    await client.query('COMMIT');
    return { cancelled: true };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Get booking settings from database
const getBookingSettings = async (executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       timezone,
       availability_interval_minutes,
       hold_duration_minutes,
       changeover_duration_minutes
     FROM booking_settings
     WHERE id = 1
     LIMIT 1`
  );

  return result.rows[0] || null;
};

// Get operating hours for a specific weekday
// weekday: 0 = Sunday, 6 = Saturday
const getOperatingHours = async (weekday, executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       weekday,
       open_time,
       close_time,
       is_active
     FROM operating_hours
     WHERE weekday = $1
       AND is_active = TRUE
     ORDER BY open_time ASC`,
    [weekday]
  );

  return result.rows;
};

// Get cleaning windows for a specific weekday
const getCleaningWindows = async (weekday, executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       weekday,
       start_time,
       end_time,
       description
     FROM cleaning_windows
     WHERE weekday = $1
       AND is_active = TRUE
     ORDER BY start_time ASC`,
    [weekday]
  );

  return result.rows;
};

// Get active booking durations
const getBookingDurations = async (executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       duration_minutes,
       display_label,
       sort_order
     FROM booking_durations
     WHERE is_active = TRUE
     ORDER BY sort_order ASC, duration_minutes ASC`
  );

  return result.rows;
};

// Get schedule exception for a specific date
const getScheduleException = async (date, executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       exception_date,
       is_closed,
       open_time,
       close_time,
       reason
     FROM booking_schedule_exceptions
     WHERE exception_date = $1
     LIMIT 1`,
    [date]
  );

  return result.rows[0] || null;
};

// Get all active pricing rules
const getActivePricingRules = async (executor = pool) => {
  const result = await executor.query(
    `SELECT
       id,
       rule_name,
       start_time,
       end_time,
       price_per_hour,
       is_default,
       applicable_days
     FROM booking_pricing_rules
     WHERE is_active = TRUE
     ORDER BY
       is_default ASC,
       created_at DESC`
  );

  return result.rows;
};

const getPodForAvailability = async (podId, executor = pool) => {
  const result = await executor.query(
    `SELECT id, name, status
       FROM pods
      WHERE id = $1
        AND deleted_at IS NULL
        AND status = 'AVAILABLE'
      LIMIT 1`,
    [podId]
  );

  return result.rows[0] || null;
};

// Read only the selected pod's nearby bookings. The service applies hold
// expiry and confirmed-booking rules, including the configured changeover.
const getAvailabilityBookings = async ({
  podId,
  date,
  timezone,
}, executor = pool) => {
  const result = await executor.query(
    `SELECT
       start_time,
       end_time,
       hold_expires_at,
       status,
       payment_status
     FROM bookings
     WHERE pod_id = $1
       AND deleted_at IS NULL
       AND start_time < (($2::date + 1)::timestamp AT TIME ZONE $3)
       AND end_time > (($2::date::timestamp AT TIME ZONE $3) - INTERVAL '1 day')`,
    [podId, date, timezone]
  );

  return result.rows;
};

// Load one consistent configuration and booking snapshot for an availability
// response. This transaction is explicitly read-only.
const getAvailabilityData = async ({ podId, date, weekday, executor = pool }) => {
  const settings = await getBookingSettings(executor);
  if (!settings) return { settings: null };

  const [pod, durations, operatingHours, cleaningWindows, scheduleException, pricingRules] = await Promise.all([
    getPodForAvailability(podId, executor),
    getBookingDurations(executor),
    getOperatingHours(weekday, executor),
    getCleaningWindows(weekday, executor),
    getScheduleException(date, executor),
    getActivePricingRules(executor),
  ]);
  const bookings = await getAvailabilityBookings(
    { podId, date, timezone: settings.timezone },
    executor
  );

  return { settings, pod, durations, operatingHours, cleaningWindows, scheduleException, pricingRules, bookings };
};

const getAvailabilitySnapshot = async ({ podId, date, weekday }, executorPool = pool) => {
  const client = await executorPool.connect();

  try {
    await client.query(
      'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
    );

    const snapshot = await getAvailabilityData({ podId, date, weekday, executor: client });

    await client.query('COMMIT');

    return snapshot;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports = {
  getActivePod,
  getCustomerProfileId,
  getDefaultPricingRule,
  getPricingRuleForTime,
  hasBookingConflict,
  createBookingHold,
  createGroupBooking,
  findBookingById,
  findBookingsByUserId,
  payBookingWithWallet,
  cancelBookingHold,
  expireBookingHolds,
  completeEndedBookings,
  getGroupBookingExpiryMinutes,
  listGroupInvitations,
  getGroupBookingDetails,
  respondToGroupInvitation,
  cancelGroupBooking,

  // Database-driven booking configurations
  getBookingSettings,
  getOperatingHours,
  getCleaningWindows,
  getBookingDurations,
  getScheduleException,
  getActivePricingRules,
  getAvailabilityData,
  getAvailabilitySnapshot,
};
