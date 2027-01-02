const { readiness, coordinateRecovery } = require('./bookingReadiness');
const { schedule } = require('./bookingSchedule');
const pool = require('../../../shared/db/bookingPools').getBookingPool();
const walletRepository = require('../../payments/index');
const groupWalletWorkflow = require('./groupWalletWorkflowRepository');
const { toCents, toDecimal, splitGroupTotal } = require('../../../shared/money/groupBookingMoney');
const crypto = require('crypto');
const { hashPasscode, encryptPasscode, decryptPasscode } = require('../access/passcodeCrypto');
const { lockContact } = require('./bookingContact');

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

const isActiveBookingCustomer = async (userId, executor = pool) => {
  const { rows: [result] } = await executor.query(`SELECT EXISTS (
    SELECT 1 FROM users u JOIN customer_profiles cp ON cp.user_id = u.id
    WHERE u.id = $1 AND u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
  ) AS active`, [userId]);
  return result.active;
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
async function insertVersioned(client, customer, pod, type, start, calculated) {
  const {rules,decision} = calculated.configuration;
  const hold = type==='SOLO' ? rules.soloHoldMinutes : rules.groupSharedDeadlineMinutes;
  return client.query(`SELECT issued.*,clock_timestamp() AS server_now
    FROM public.issue_booking($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) issued`,
    [customer,pod,type,start,calculated.endTime,calculated.totalAmount,decision.version,
      rules.changeoverDurationMinutes,rules.paidCancellationWindowMinutes,hold]);
}

const createBookingHold = async ({
  customerId,
  podId,
  bookingType,
  startTime,
  validateAndPrice,
}, executorPool = pool, { identityPool } = {}) => {
  const client = await executorPool.connect();

  let contact;
  try {
    await client.query('BEGIN');

    contact = await lockContact(client, executorPool, customerId, undefined, { identityPool });
    const mode = await readiness(client);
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
    const bookingResult = mode === 'versioned'
      ? await insertVersioned(client, customerId, podId, bookingType, startTime, calculated)
      : await client.query(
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
    await contact?.release();
  }
};

const participantHistoryAccess = "(viewer.status IN ('ACCEPTED', 'PAID') OR to_jsonb(viewer)->>'accepted_at' IS NOT NULL)";

// Booking history access and access-pass authorization are separate. Payment references are viewer-scoped.
const findBookingById = async (bookingId, customerId, accessOnly = false) => {
  const query = accessOnly ? require('../access/isolatedIntegration').accessQuery
    : (db, sql, args) => db.query(sql(false), args);
  const result = await query(pool, isolated =>
    `SELECT b.*, clock_timestamp() AS server_now,
            ${!accessOnly ? '' : isolated ? `
              true AS durable,
              CASE WHEN (SELECT sum(amount) FROM payments WHERE booking_id=b.id AND payment_type='BOOKING'
                AND status='SUCCESS' AND paid_at IS NOT NULL)=b.total_amount
                AND payment.viewer_payment_status='SUCCESS' AND payment.payment_date=bp.created_at
                AND payment.amount=CASE WHEN b.booking_type='SOLO' THEN b.total_amount ELSE viewer.split_amount END
              THEN coalesce(fitpod_access.presentation(b.id),'REVIEW_REQUIRED')
              ELSE 'ACCESS_DENIED' END AS lifecycle,`
              : `(to_regnamespace('fitpod_access') IS NOT NULL OR
                 coalesce(to_jsonb(p)->>'tuya_device_id','') LIKE 'mock:%') AS access_blocked,`}
            p.name AS pod_name, to_jsonb(p)->>'pod_number' AS pod_number,
            viewer.status AS participant_status, (b.customer_id = $2) AS is_organizer, viewer.split_amount AS viewer_share,
            ${accessOnly === true ? 'bp.passcode_ciphertext, bp.passcode_iv, bp.passcode_auth_tag,' : ''}
            bp.status AS passcode_status,
            bp.valid_from AS passcode_valid_from,
            bp.valid_until AS passcode_valid_until,
            (b.status = 'CONFIRMED' AND bp.status = 'ACTIVE' AND bp.valid_from <= statement_timestamp()
             AND bp.valid_until > statement_timestamp() AND b.start_time <= statement_timestamp()
             AND b.end_time > statement_timestamp() AND (b.booking_type = 'SOLO' OR
             (viewer.status = 'PAID' AND payment.viewer_payment_status = 'SUCCESS'))) AS can_decrypt_passcode,
            payment.payment_method,
            payment.payment_date,
            payment.transaction_id, payment.viewer_payment_status
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
       LEFT JOIN booking_participants viewer ON b.booking_type = 'SHARED' AND viewer.booking_id = b.id AND viewer.customer_id = $2
       LEFT JOIN LATERAL (
         SELECT pay.amount, pay.payment_gateway AS payment_method,
                pay.paid_at AS payment_date, pay.status AS viewer_payment_status,
                COALESCE(pay.gateway_transaction_id::text, pay.merchant_order_id, pay.id::text) AS transaction_id
           FROM payments pay
          WHERE pay.booking_id = b.id AND pay.customer_id = $2 AND pay.payment_type = 'BOOKING'
          ORDER BY CASE WHEN b.payment_status = 'COMPLETED'
                          AND pay.status = 'SUCCESS' AND (pay.payment_gateway = 'WALLET' OR EXISTS (
                            SELECT 1 FROM booking_passcodes issued
                             WHERE issued.booking_id = b.id AND issued.created_at = pay.paid_at
                          )) THEN 0 ELSE 1 END,
                   pay.paid_at DESC NULLS LAST, pay.created_at DESC
          LIMIT 1
       ) payment ON TRUE
       LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
         AND (b.status IN ('CONFIRMED', 'COMPLETED') OR (b.status = 'CANCELLED' AND bp.status = 'REVOKED'))
         AND b.payment_status = 'COMPLETED'
         AND (b.customer_id = $2 OR (viewer.status = 'PAID' AND payment.viewer_payment_status = 'SUCCESS'))
      WHERE b.id = $1
        AND (b.customer_id = $2 OR ${participantHistoryAccess})
        AND b.deleted_at IS NULL`,
    [bookingId, customerId]
  );

  const row = result.rows[0];
  if (!row) return null;
  const { passcode_ciphertext, passcode_iv, passcode_auth_tag, can_decrypt_passcode, ...booking } = row;
  return {
    ...booking,
    access_passcode: accessOnly === true && !row.access_blocked &&
      (!row.durable || row.lifecycle === 'ACTIVE') && can_decrypt_passcode && passcode_ciphertext
      ? decryptPasscode({
          ciphertext: passcode_ciphertext,
          iv: passcode_iv,
          authTag: passcode_auth_tag,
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
    `WITH customer AS (SELECT id FROM customer_profiles WHERE user_id = $1), visible AS (
       SELECT b.id FROM bookings b JOIN customer c ON c.id = b.customer_id
       UNION
       SELECT b.id FROM booking_participants viewer JOIN customer c ON c.id = viewer.customer_id
       JOIN bookings b ON b.id = viewer.booking_id AND b.booking_type = 'SHARED'
       WHERE ${participantHistoryAccess}
     ) SELECT b.id, b.pod_id, b.booking_type, b.start_time, b.end_time, b.created_at,
            b.hold_expires_at, clock_timestamp() AS server_now,
            b.total_amount, b.payment_status, b.status, p.name AS pod_name, p.location AS pod_location,
            (b.customer_id = c.id) AS is_organizer, viewer.split_amount AS viewer_share,
            CASE WHEN b.booking_type = 'SHARED' AND b.status = 'PENDING' THEN (
              SELECT json_build_object(
                'accepted', count(*) FILTER (WHERE bp.status IN ('ACCEPTED', 'PAID')),
                'pending', count(*) FILTER (WHERE bp.status = 'PENDING'),
                'declined', count(*) FILTER (WHERE bp.status = 'DECLINED'),
                'expired', count(*) FILTER (WHERE bp.status = 'EXPIRED'),
                'estimated_share', max(bp.split_amount) FILTER (WHERE bp.customer_id = c.id)
              ) FROM booking_participants bp WHERE bp.booking_id = b.id
            ) END AS group_progress,
            (SELECT pay.merchant_order_id FROM payments pay
              WHERE pay.booking_id = b.id AND pay.payment_type = 'BOOKING'
                AND pay.customer_id = c.id AND b.customer_id = c.id
                AND pay.payment_gateway = 'PAYHERE' AND pay.status = 'PENDING'
              ORDER BY pay.created_at DESC LIMIT 1) AS payhere_order_id
       FROM visible JOIN bookings b ON b.id = visible.id CROSS JOIN customer c
       LEFT JOIN booking_participants viewer ON b.booking_type = 'SHARED' AND viewer.booking_id = b.id AND viewer.customer_id = c.id
       LEFT JOIN pods p ON p.id = b.pod_id
      WHERE b.deleted_at IS NULL
      ORDER BY b.start_time DESC`,
    [userId]
  );
  const groups = result.rows.filter((row) => row.group_progress).map((row) => row.id);
  const workflows = await groupWalletWorkflow.getWorkflowViews(groups);
  return result.rows.map((row) => {
    const workflow = workflows.get(row.id);
    return workflow ? { ...row, group_phase: workflow.phase, group_round: workflow.round_number,
      group_ready: Boolean(workflow.ready_at), group_deadline: workflow.phase === 'REVIEW' || workflow.round_number === 2
        ? workflow.confirmation_expires_at : workflow.invitation_expires_at } : row;
  });
};

const createPayhereBookingPayment = async ({ bookingId, userId, orderId }) => {
  const result = await pool.query(
    `INSERT INTO payments (customer_id, booking_id, payment_type, amount, payment_gateway, merchant_order_id, status)
     SELECT b.customer_id, b.id, 'BOOKING', b.total_amount, 'PAYHERE', $3, 'PENDING'
       FROM bookings b JOIN customer_profiles cp ON cp.id = b.customer_id
      WHERE b.id = $1 AND cp.user_id = $2 AND b.payment_status = 'PENDING'
        AND b.hold_expires_at > NOW() AND b.deleted_at IS NULL
     RETURNING id, amount, customer_id, booking_id`,
    [bookingId, userId, orderId]
  );
  if (!result.rowCount) throw Object.assign(new Error('Booking hold expired or not found.'), { statusCode: 409 });
  return result.rows[0];
};

const getPayhereBookingPayment = async ({ orderId, userId }) => {
  const result = await pool.query(
    `SELECT p.status, p.amount, b.id AS booking_id, b.payment_status
       FROM payments p JOIN bookings b ON b.id = p.booking_id
       JOIN customer_profiles cp ON cp.id = p.customer_id
      WHERE p.merchant_order_id = $1 AND p.payment_type = 'BOOKING' AND cp.user_id = $2`,
    [orderId, userId]
  );
  const row = result.rows[0];
  if (!row) return null;
  const booking = row.status === 'SUCCESS' ? await getBookingForUser(row.booking_id, userId) : null;
  const paymentOutcome = require('../../payments/services/paymentLifecycle').canonicalStatus(row.status);
  return { status: paymentOutcome === 'SUCCESS' ? 'paid' : paymentOutcome?.toLowerCase() ?? 'unknown', paymentOutcome, booking };
};

const getBookingForUser = async (bookingId, userId) => {
  const customerId = await getCustomerProfileId(userId);
  return customerId ? findBookingById(bookingId, customerId) : null;
};

const payBookingWithWallet = async ({ bookingId, userId }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await coordinateRecovery(client);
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
      throw Object.assign(new Error('Group bookings do not support manual wallet checkout.'), { statusCode: 409 });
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

    const { walletBalance } = await walletRepository.recordBookingDebit(client, {
      walletId: wallet.id, customerId: booking.customer_id, bookingId: booking.id,
      amount: booking.total_amount, orderId: `BK-${booking.id}`,
    });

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
    await require('../access/isolatedIntegration').confirmed(client, booking.id);
    await client.query('COMMIT');
    return {
      bookingId: booking.id,
      status: 'COMPLETED',
      bookingStatus: 'CONFIRMED',
      paymentMethod: 'WALLET',
      amount: Number(booking.total_amount),
      walletBalance,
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
      `SELECT b.id, b.status, b.payment_status, b.hold_expires_at, b.booking_type,
              (b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= clock_timestamp()) AS is_expired
         FROM bookings b
         JOIN customer_profiles cp ON cp.id = b.customer_id
        WHERE b.id = $1 AND cp.user_id = $2 AND b.deleted_at IS NULL
        FOR UPDATE OF b`,
      [bookingId, userId]
    );
    const booking = result.rows[0];
    if (!booking) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
    if (booking.booking_type === 'SHARED' && (await groupWalletWorkflow.getWorkflowView(bookingId, client))?.protocol_version === 2) {
      throw Object.assign(new Error('Use Group Booking cancellation for shared bookings.'), { statusCode: 409 });
    }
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
    // Expiry uses only the issued deadline and never waits for configuration recovery.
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

// Friendship endpoints refer to customer_profiles.user_id. Booking participants use customer_profiles.id.
const listAcceptedBookingFriends = async (customerId, executor = pool, inviteeIds = null) => {
  const result = await executor.query(
    `WITH eligible AS (
       SELECT friend.id, u.name
         FROM customer_profiles owner
         JOIN users organizer ON organizer.id = owner.user_id
         JOIN customer_friend_requests r
           ON (r.sender_customer_id = owner.user_id OR r.receiver_customer_id = owner.user_id)
         JOIN customer_profiles friend ON friend.user_id = CASE
           WHEN r.sender_customer_id = owner.user_id THEN r.receiver_customer_id ELSE r.sender_customer_id END
         JOIN users u ON u.id = friend.user_id
        WHERE owner.id = $1 AND r.status = 'ACCEPTED' AND r.deleted_at IS NULL
          AND organizer.user_type = 'CUSTOMER' AND organizer.account_status = 'ACTIVE' AND organizer.deleted_at IS NULL
          AND friend.id <> owner.id AND u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
          AND ($2::uuid[] IS NULL OR friend.id = ANY($2::uuid[]))
        ${inviteeIds ? 'FOR SHARE OF r' : ''}
     ) SELECT DISTINCT id, name FROM eligible ORDER BY name, id`,
    [customerId, inviteeIds]
  );
  return result.rows;
};

const consumeGroupEligibilityQuota = async (customerId) => {
  const result = await pool.query(
    `INSERT INTO group_booking_eligibility_limits AS quota (customer_id, window_started_at, attempts)
      VALUES ($1, clock_timestamp(), 1)
      ON CONFLICT (customer_id) DO UPDATE SET
        window_started_at = CASE WHEN quota.window_started_at <= clock_timestamp() - INTERVAL '15 minutes'
          THEN clock_timestamp() ELSE quota.window_started_at END,
        attempts = CASE WHEN quota.window_started_at <= clock_timestamp() - INTERVAL '15 minutes'
          THEN 1 ELSE quota.attempts + 1 END
      WHERE quota.attempts < 12 OR quota.window_started_at <= clock_timestamp() - INTERVAL '15 minutes'
      RETURNING attempts`, [customerId]
  );
  return result.rowCount > 0;
};

const getGroupQuoteContext = async (podId) => {
  const { rows } = await pool.query(
    `SELECT id, name, status, capacity, clock_timestamp() AS database_now FROM pods
      WHERE id = $1 AND deleted_at IS NULL AND status = 'AVAILABLE'`, [podId]
  );
  return { pod: rows[0], settings: await getBookingSettings(), databaseNow: rows[0]?.database_now };
};

const createGroupBooking = async ({
  organizerId,
  inviteeCustomerProfileIds,
  podId,
  startTime,
  validateAndPrice,
  organizerAuthorization,
  exactRequest,
}, executorPool = pool) => {
  const client = await executorPool.connect();
  try {
    await client.query('BEGIN');
    const mode = await readiness(client);
    if (mode === 'versioned' && !exactRequest) {
      throw Object.assign(new Error('Shared deadline authorization required.'), { statusCode:409 });
    }
    const pod = await client.query(
      `SELECT id, name, status, capacity FROM pods
        WHERE id = $1 AND deleted_at IS NULL AND status = 'AVAILABLE'
        FOR UPDATE`,
      [podId]
    );
    if (!pod.rowCount || String(pod.rows[0].id) !== String(podId)) {
      const error = new Error('Selected pod is not available.');
      error.statusCode = 409;
      throw error;
    }
    const capacity = Number(pod.rows[0].capacity);
    if (!Number.isInteger(capacity) || inviteeCustomerProfileIds.length + 1 > capacity) {
      throw Object.assign(new Error('The selected pod cannot accommodate this group.'), { statusCode: 400 });
    }
    const invitees = await listAcceptedBookingFriends(organizerId, client, inviteeCustomerProfileIds);
    if (invitees.length !== inviteeCustomerProfileIds.length) {
      throw Object.assign(new Error('Only accepted friends can be invited.'), { statusCode: 403 });
    }

    const settings = await getBookingSettings(client);
    if (!settings) {
      const error = new Error('Booking settings have not been configured.');
      error.statusCode = 503;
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
    const totalCents = toCents(calculated.totalAmount);
    const shares = splitGroupTotal(totalCents, organizerId, inviteeCustomerProfileIds);
    if (shares.some(({ amountCents }) => amountCents <= 0)) throw new Error('Calculated group booking total is invalid.');
    if (exactRequest) {
      const eligible = await walletRepository.getExactBookingWalletEligibility(shares, client);
      if (eligible.size !== shares.length) throw Object.assign(new Error('One or more participants are unavailable.'), { statusCode: 409 });
    } else if (organizerAuthorization) {
      const eligible = await walletRepository.getBookingWalletEligibility(shares.map(({ customerId }) => customerId), shares[0].amountCents, client);
      if (eligible.size !== shares.length) throw Object.assign(new Error('One or more wallets do not cover the estimate.'), { statusCode: 409 });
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

    const bookingResult = mode === 'versioned'
      ? await insertVersioned(client, organizerId, podId, 'SHARED', startTime, calculated)
      : await client.query(
      `INSERT INTO bookings (
         customer_id, pod_id, booking_type, start_time, end_time,
         hold_expires_at, total_amount, payment_status, status
       ) VALUES ($1, $2, 'SHARED', $3, $4,
         clock_timestamp() + INTERVAL '5 minutes', $5, 'PENDING', 'PENDING')
       RETURNING *, clock_timestamp() AS server_now`,
      [organizerId, podId, startTime, calculated.endTime, calculated.totalAmount]
    );
    const booking = bookingResult.rows[0];
    await insertPricingBreakdowns(booking.id, calculated.pricingSegments, client);

    const participants = shares.map(({ customerId, amountCents }, index) => ({
      customerId,
      status: index === 0 ? 'ACCEPTED' : 'PENDING',
      splitAmount: Number(toDecimal(amountCents)),
    }));
    for (const participant of participants) {
      await client.query(
        `INSERT INTO booking_participants (booking_id, customer_id, split_amount, status)
         VALUES ($1, $2, $3, $4)`,
        [booking.id, participant.customerId, participant.splitAmount, participant.status]
      );
    }
    if (exactRequest) await require('./twoRoundGroupRepository').stageTwoRound(client, booking, exactRequest);
    else if (organizerAuthorization) await groupWalletWorkflow.stageGroupWorkflow(client, { booking, organizerAuthorization });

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
    `SELECT bp.id AS invitation_id, b.id AS booking_id, b.start_time, b.end_time, b.total_amount,
            b.hold_expires_at, b.status AS booking_status, b.payment_status,
            bp.status AS invitation_status, bp.split_amount,
            p.id AS pod_id, p.name AS pod_name,
            organizer.id AS organizer_id, organizer.name AS organizer_name,
            (SELECT count(*)::int FROM booking_participants members WHERE members.booking_id = b.id) AS participant_count,
            (SELECT count(*)::int FROM booking_participants members WHERE members.booking_id = b.id
               AND members.status IN ('PENDING', 'ACCEPTED', 'PAID')) AS active_participant_count,
            b.customer_id = bp.customer_id AS is_organizer,
            statement_timestamp() AS server_now,
            (b.status = 'EXPIRED' OR (b.status = 'PENDING' AND b.hold_expires_at <= statement_timestamp())) AS is_expired,
            COALESCE(bp.status = 'PENDING' AND b.status = 'PENDING' AND b.payment_status = 'PENDING'
              AND b.hold_expires_at > statement_timestamp(), FALSE) AS actionable
       FROM booking_participants bp
       JOIN bookings b ON b.id = bp.booking_id
       JOIN pods p ON p.id = b.pod_id
       JOIN customer_profiles organizer_profile ON organizer_profile.id = b.customer_id
       JOIN users organizer ON organizer.id = organizer_profile.user_id
      WHERE bp.customer_id = $1 AND b.booking_type = 'SHARED'
        AND b.deleted_at IS NULL
      ORDER BY b.created_at DESC`,
    [customerId]
  );
  return result.rows;
};

const findReceivedInvitationBookingId = async (invitationId, customerId) => {
  const result = await pool.query(
    `SELECT b.id FROM booking_participants bp
       JOIN bookings b ON b.id = bp.booking_id
      WHERE bp.id = $1 AND bp.customer_id = $2
        AND b.booking_type = 'SHARED' AND b.deleted_at IS NULL`,
    [invitationId, customerId]
  );
  return result.rows[0]?.id || null;
};

const getGroupBookingDetails = async (bookingId, customerId) => {
  const result = await pool.query(
    `SELECT b.*, p.name AS pod_name, p.location AS pod_location, statement_timestamp() AS server_now,
            (b.status = 'EXPIRED' OR (b.status = 'PENDING' AND b.hold_expires_at <= statement_timestamp())) AS is_expired,
            organizer.id AS organizer_id, organizer.name AS organizer_name,
            (SELECT COALESCE(sum(paid.amount), 0) FROM payments paid
              WHERE paid.booking_id = b.id AND paid.payment_type = 'BOOKING'
                AND paid.status = 'SUCCESS' AND paid.payment_gateway = 'WALLET'
                AND EXISTS (SELECT FROM booking_participants member
                  WHERE member.booking_id = b.id AND member.customer_id = paid.customer_id
                    AND member.status = 'PAID')) AS group_paid,
            (SELECT pay.merchant_order_id FROM payments pay
              WHERE b.customer_id = $2 AND pay.booking_id = b.id AND pay.payment_type = 'BOOKING'
                AND pay.payment_gateway = 'PAYHERE' AND pay.status = 'PENDING'
              ORDER BY pay.created_at DESC LIMIT 1) AS payhere_order_id
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
       JOIN customer_profiles organizer_profile ON organizer_profile.id = b.customer_id
       JOIN users organizer ON organizer.id = organizer_profile.user_id
      WHERE b.id = $1 AND b.booking_type = 'SHARED' AND b.deleted_at IS NULL
        AND (b.customer_id = $2 OR EXISTS (
          SELECT 1 FROM booking_participants access
           WHERE access.booking_id = b.id AND access.customer_id = $2
             AND (b.status NOT IN ('CONFIRMED', 'COMPLETED') OR access.status IN ('ACCEPTED', 'PAID'))
        ))`,
    [bookingId, customerId]
  );
  if (!result.rows[0]) return null;
  const participantResult = await pool.query(
    `SELECT bp.id AS invitation_id, bp.customer_id, bp.split_amount, bp.status, u.name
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
         FROM bookings WHERE id = $1 AND booking_type = 'SHARED' AND deleted_at IS NULL FOR UPDATE`,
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
    if (booking.status === 'EXPIRED' || (booking.status === 'PENDING' && booking.payment_status === 'PENDING' && booking.is_expired)) {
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
    const updated = await client.query(
      `UPDATE booking_participants SET status = $2 WHERE id = $1 AND status = 'PENDING'
        AND EXISTS (SELECT 1 FROM bookings b WHERE b.id = $3 AND b.hold_expires_at > clock_timestamp())`,
      [participant.id, response, bookingId]
    );
    if (updated.rowCount === 0) {
      await client.query('ROLLBACK');
      return { error: 'This invitation has expired.', statusCode: 410 };
    }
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
        WHERE id = $1 AND customer_id = $2 AND booking_type = 'SHARED' AND deleted_at IS NULL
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
    const pendingPayHere = await client.query(
      `SELECT 1 FROM payments WHERE booking_id = $1 AND payment_type = 'BOOKING'
        AND payment_gateway = 'PAYHERE' AND status = 'PENDING' LIMIT 1`, [bookingId]
    );
    if (pendingPayHere.rows.length > 0) {
      await client.query('ROLLBACK');
      return { error: 'A PayHere payment is still being verified.', statusCode: 409 };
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
       clock_timestamp() AS server_now,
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
const getActivePricingRules = async (executor = pool, podId = null, scoped = false) => {
  if (!scoped) {
    // An undefined-column error aborts the surrounding transaction before a fallback can run.
    const { rows } = await executor.query(`SELECT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid = 'booking_pricing_rules'::regclass
        AND attname = 'pod_id' AND NOT attisdropped
    ) AS pod_pricing`);
    if (rows[0]?.pod_pricing === false) {
      const result = await executor.query(`SELECT id,rule_name,start_time,end_time,price_per_hour,
        is_default,applicable_days FROM booking_pricing_rules WHERE is_active = TRUE
        ORDER BY is_default ASC, created_at DESC`);
      return result.rows;
    }
  }
  const result = await executor.query(
      `SELECT
       id,
       rule_name,
       start_time,
       end_time,
       price_per_hour,
       is_default,
       applicable_days
     FROM booking_pricing_rules r
     WHERE r.is_active = TRUE
       AND ($1::uuid IS NULL OR r.pod_id = $1::uuid OR (NOT $2::boolean AND r.pod_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM booking_pricing_rules scoped WHERE scoped.pod_id = $1::uuid AND scoped.is_active = TRUE
       )))
       ORDER BY
       r.is_default ASC,
       r.created_at DESC`, [podId,scoped]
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
  issued = false,
}, executor = pool) => {
  const result = await executor.query(
    `SELECT
       start_time,
       end_time,
       ${issued ? "occupied_until," : ""}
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
// response. Versioned reads need FOR SHARE, which PostgreSQL excludes in READ ONLY.
const getAvailabilityData = async ({ podId, date, weekday, executor = pool }) => {
  const selectedPod = await getPodForAvailability(podId,executor);
  const resolved = await schedule(executor,date,false,podId);
  if (resolved) {
    const pricingRules = await getActivePricingRules(executor,podId,resolved.decision.scoped === true);
    const bookings = await getAvailabilityBookings({podId,date,timezone:'Asia/Colombo',issued:true},executor);
    return {...resolved,pod:selectedPod,pricingRules,bookings};
  }
  const settings = await getBookingSettings(executor);
  if (!settings) return { settings: null };

  const [pod, durations, operatingHours, cleaningWindows, scheduleException, pricingRules] = await Promise.all([
    getPodForAvailability(podId, executor),
    getBookingDurations(executor),
    getOperatingHours(weekday, executor),
    getCleaningWindows(weekday, executor),
    getScheduleException(date, executor),
    getActivePricingRules(executor,podId),
  ]);
  const bookings = await getAvailabilityBookings(
    { podId, date, timezone: settings.timezone },
    executor
  );

  return { settings, pod, durations, operatingHours, cleaningWindows, scheduleException, pricingRules, bookings };
};

const getDatedDurations = async (date, executorPool=pool, includeOptions=false, podId) => {
  const client = await executorPool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const resolved = await schedule(client,date,includeOptions,podId);
    const durations = resolved ? resolved.durations : await getBookingDurations(client);
    const result = includeOptions ? resolved || { durations, settings: await getBookingSettings(client) } : durations;
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
};

const getAvailabilitySnapshot = async ({ podId, date, weekday }, executorPool = pool) => {
  const client = await executorPool.connect();

  try {
    await client.query(
      'BEGIN ISOLATION LEVEL REPEATABLE READ'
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
  getDatedDurations,
  isActiveBookingCustomer,
  getActivePod,
  getCustomerProfileId,
  getDefaultPricingRule,
  getPricingRuleForTime,
  hasBookingConflict,
  createBookingHold,
  createGroupBooking,
  findBookingById,
  findBookingsByUserId,
  createPayhereBookingPayment,
  getPayhereBookingPayment,
  payBookingWithWallet,
  cancelBookingHold,
  expireBookingHolds,
  completeEndedBookings,
  listGroupInvitations,
  listAcceptedBookingFriends,
  consumeGroupEligibilityQuota,
  getGroupQuoteContext,
  findReceivedInvitationBookingId,
  getGroupBookingDetails,
  getGroupWorkflowView: groupWalletWorkflow.getWorkflowView,
  getGroupWorkflowViews: groupWalletWorkflow.getWorkflowViews,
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
