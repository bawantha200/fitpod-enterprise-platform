const { utcTimestamp, groupRosterJoin, participantCount } = require('./adminBookingEvidence');

// Retrieve carry-in candidates for the configured buffer. Per-day availability membership
// mirrors getAvailabilityBookings, including its existing lookback cutoff.
const bookingCalendarQuery = `
  WITH selected_pod AS (
    SELECT id, name, location, status, capacity
    FROM pods WHERE id = $1::uuid AND deleted_at IS NULL
  ), settings AS (
    SELECT timezone, availability_interval_minutes, changeover_duration_minutes,
      hold_duration_minutes, group_booking_expiry_minutes
    FROM booking_settings WHERE id = 1
  ), days AS (
    SELECT $2::date + offset_days AS local_date,
      EXTRACT(DOW FROM ($2::date + offset_days))::integer AS weekday,
      (($2::date + offset_days)::timestamp AT TIME ZONE $4) AS day_start,
      (($2::date + offset_days + 1)::timestamp AT TIME ZONE $4) AS day_end
    FROM generate_series(0, $3::date - $2::date) AS offsets(offset_days)
  ), bookings_in_range AS (
    SELECT b.id, b.booking_type, b.status, b.payment_status, b.start_time, b.end_time,
      b.hold_expires_at, b.customer_id, (to_jsonb(b)->>'occupied_until')::timestamptz AS occupied_until
    FROM bookings b
    JOIN selected_pod pod ON pod.id = b.pod_id
    CROSS JOIN settings
    WHERE b.deleted_at IS NULL
      AND (b.status IN ('CONFIRMED', 'COMPLETED', 'PENDING')
        OR (b.status = 'CANCELLED'
          AND b.start_time < (date_trunc('day', statement_timestamp() AT TIME ZONE $4) AT TIME ZONE $4)))
      AND b.start_time < (($3::date + 1)::timestamp AT TIME ZONE $4)
      AND b.end_time > LEAST(
        ($2::date::timestamp AT TIME ZONE $4) - INTERVAL '1 day',
        ($2::date::timestamp AT TIME ZONE $4) - settings.changeover_duration_minutes * INTERVAL '1 minute'
      )
  )
  SELECT json_build_object(
    'requiresReadiness', session_user='fitpod_booking_v4' OR to_regclass('public.booking_configuration_revisions') IS NOT NULL
      OR to_regprocedure('public.booking_version_required()') IS NOT NULL,
    'pod', row_to_json(pod),
    'asOf', ${utcTimestamp('statement_timestamp()')},
    'settings', (SELECT row_to_json(settings) FROM settings),
    'durations', (
      SELECT COALESCE(json_agg(row_to_json(d) ORDER BY d.sort_order, d.duration_minutes), '[]'::json)
      FROM (SELECT id, duration_minutes, display_label, sort_order FROM booking_durations WHERE is_active) d
    ),
    'pricingRules', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', pr.id, 'rule_name', pr.rule_name, 'start_time', pr.start_time, 'end_time', pr.end_time,
        'price_per_hour', pr.price_per_hour::text, 'is_default', pr.is_default, 'applicable_days', pr.applicable_days
      ) ORDER BY pr.is_default, pr.created_at DESC), '[]'::json)
      FROM booking_pricing_rules pr WHERE pr.is_active
    ),
    'days', (
      SELECT json_agg(json_build_object(
        'date', to_char(d.local_date, 'YYYY-MM-DD'),
        'start', ${utcTimestamp('d.day_start')}, 'end', ${utcTimestamp('d.day_end')},
        'operatingHours', (
          SELECT COALESCE(json_agg(json_build_object('open_time', h.open_time, 'close_time', h.close_time)
            ORDER BY h.open_time), '[]'::json)
          FROM operating_hours h WHERE h.weekday = d.weekday AND h.is_active
        ),
        'cleaningWindows', (
          SELECT COALESCE(json_agg(json_build_object(
            'id', c.id, 'start_time', c.start_time, 'end_time', c.end_time, 'description', c.description,
            'startTime', ${utcTimestamp('(d.local_date + c.start_time) AT TIME ZONE $4')},
            'endTime', ${utcTimestamp('(d.local_date + c.end_time) AT TIME ZONE $4')}
          ) ORDER BY c.start_time, c.id), '[]'::json)
          FROM cleaning_windows c WHERE c.weekday = d.weekday AND c.is_active
        ),
        'scheduleException', (
          SELECT json_build_object('id', e.id, 'is_closed', e.is_closed, 'open_time', e.open_time,
            'close_time', e.close_time, 'reason', e.reason)
          FROM booking_schedule_exceptions e WHERE e.exception_date = d.local_date
        )
      ) ORDER BY d.local_date) FROM days d
    ),
    'bookings', (
      SELECT COALESCE(json_agg(json_build_object(
        'id', b.id, 'booking_type', b.booking_type, 'status', b.status, 'payment_status', b.payment_status,
        'start_time', ${utcTimestamp('b.start_time')}, 'end_time', ${utcTimestamp('b.end_time')},
        'occupied_until', ${utcTimestamp('b.occupied_until')},
        'hold_expires_at', ${utcTimestamp('b.hold_expires_at')},
        'customerName', u.name, 'participantCount', ${participantCount},
        'eventDays', ARRAY(
          SELECT to_char(d.local_date, 'YYYY-MM-DD') FROM days d
          WHERE b.start_time < d.day_end AND b.end_time > d.day_start
          ORDER BY d.local_date
        ),
        'availabilityDays', ARRAY(
          SELECT to_char(d.local_date, 'YYYY-MM-DD') FROM days d
          WHERE b.start_time < d.day_end AND b.end_time > d.day_start - INTERVAL '1 day'
          ORDER BY d.local_date
        )
      ) ORDER BY b.start_time, b.id), '[]'::json)
      FROM bookings_in_range b
      JOIN customer_profiles cp ON cp.id = b.customer_id
      JOIN users u ON u.id = cp.user_id
      ${groupRosterJoin}
    )
  ) AS snapshot
  FROM selected_pod pod`;

module.exports = { bookingCalendarQuery };
