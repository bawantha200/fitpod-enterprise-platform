-- Aggregate evidence only. Run in a read-only transaction. No historical buffer inference.
WITH evidence AS (
  SELECT b.status, b.payment_status, b.end_time, b.hold_expires_at,
         p.created_at AS confirmation_anchor, g.single_deadline, g.confirmation_expires_at,
         g.invitation_expires_at, g.booking_id IS NOT NULL AS has_workflow
  FROM public.bookings b
  LEFT JOIN public.booking_passcodes p ON p.booking_id = b.id
  LEFT JOIN public.group_booking_workflows g ON g.booking_id = b.id
  WHERE b.deleted_at IS NULL
)
SELECT s.timezone, s.availability_interval_minutes, s.changeover_duration_minutes,
       s.hold_duration_minutes, s.group_booking_expiry_minutes AS stored_group_minutes,
       (SELECT array_agg(duration_minutes ORDER BY sort_order, duration_minutes)
          FROM public.booking_durations WHERE is_active) AS active_minutes,
       (SELECT count(*) FROM public.booking_durations
          WHERE duration_minutes NOT BETWEEN 30 AND 180 OR duration_minutes % 15 <> 0) AS unsupported_durations,
       (SELECT count(*) FROM public.operating_hours WHERE is_active) AS active_periods,
       (SELECT count(DISTINCT weekday) FROM public.operating_hours
         WHERE is_active AND open_time = '04:00' AND close_time = '23:30') AS expected_weekdays,
       (SELECT count(*) FROM public.cleaning_windows WHERE is_active) AS cleaning_periods,
       (SELECT count(DISTINCT (weekday,start_time,end_time)) FROM public.cleaning_windows
         WHERE is_active AND ((start_time='12:30' AND end_time='13:00')
           OR (start_time='23:30' AND end_time='24:00'))) AS expected_cleaning,
       (SELECT count(*) FROM public.booking_schedule_exceptions) AS exceptions,
       (SELECT count(*) FROM public.payments WHERE booking_id IS NOT NULL
         AND payment_gateway='PAYHERE' AND status='PENDING') AS pending_verifications,
       counts.*
FROM public.booking_settings s CROSS JOIN LATERAL (
  SELECT count(*) AS nondeleted,
    count(*) FILTER (WHERE status='PENDING' AND hold_expires_at > now()) AS active_holds,
    count(*) FILTER (WHERE status='PENDING' AND hold_expires_at IS NULL) AS missing_hold,
    count(*) FILTER (WHERE status='PENDING' AND has_workflow AND NOT single_deadline) AS pending_legacy,
    count(*) FILTER (WHERE status='PENDING' AND has_workflow AND single_deadline) AS pending_shared,
    count(*) FILTER (WHERE single_deadline AND invitation_expires_at IS DISTINCT FROM confirmation_expires_at) AS unequal_shared,
    count(*) FILTER (WHERE status='CONFIRMED') AS confirmed,
    count(*) FILTER (WHERE status IN ('CONFIRMED','COMPLETED') AND payment_status='COMPLETED'
      AND confirmation_anchor IS NULL) AS missing_paid_anchor,
    count(*) FILTER (WHERE status IN ('CONFIRMED','COMPLETED')
      AND end_time + s.changeover_duration_minutes * interval '1 minute' > now()) AS current_buffer_candidates,
    count(*) FILTER (WHERE status='CONFIRMED' AND confirmation_anchor + interval '60 minutes' > now()) AS within_current_window
  FROM evidence
) counts WHERE s.id=1;
