const pool = require('../config/db');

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
          AND status = 'ACTIVE'
          AND deleted_at IS NULL
          AND (
            hold_expires_at IS NULL
            OR hold_expires_at > NOW()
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
    const holdDuration = Number(settings.hold_duration_minutes);
    if (!Number.isInteger(holdDuration) || holdDuration <= 0) {
      throw new Error('Invalid booking hold duration configuration.');
    }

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
      `UPDATE bookings
          SET status = 'EXPIRED',
              updated_at = NOW()
        WHERE pod_id = $1
          AND status = 'ACTIVE'
          AND payment_status = 'PENDING'
          AND deleted_at IS NULL
          AND hold_expires_at IS NOT NULL
          AND hold_expires_at <= clock_timestamp()`,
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
         $7, 'PENDING', 'ACTIVE'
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

    // Save pricing segments
    for (const segment of pricingSegments) {
      await client.query(
        `INSERT INTO booking_price_breakdowns (
           booking_id,
           pricing_rule_id,
           rule_name_snapshot,
           segment_start_time,
           segment_end_time,
           duration_minutes,
           price_per_hour,
           segment_amount
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          booking.id,
          segment.ruleId || null,
          segment.ruleName,
          segment.startTime,
          segment.endTime,
          segment.durationMinutes,
          segment.pricePerHour,
          segment.amount,
        ]
      );
    }

    await client.query('COMMIT');

    return {
      ...booking,
      durationId: calculated.durationId,
      durationLabel: calculated.durationLabel,
      durationMinutes: calculated.durationMinutes,
      pricingSegments,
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
    `SELECT b.*,
            p.name AS pod_name
       FROM bookings b
       JOIN pods p ON p.id = b.pod_id
      WHERE b.id = $1
        AND b.customer_id = $2
        AND b.deleted_at IS NULL`,
    [bookingId, customerId]
  );

  return result.rows[0] || null;
};

// Expire unpaid booking holds
const expireBookingHolds = async () => {
  const result = await pool.query(
    `UPDATE bookings
        SET status = 'EXPIRED',
            updated_at = NOW()
      WHERE status = 'ACTIVE'
        AND payment_status = 'PENDING'
        AND hold_expires_at IS NOT NULL
        AND hold_expires_at <= NOW()
      RETURNING id`
  );

  return result.rowCount;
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
  findBookingById,
  expireBookingHolds,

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
