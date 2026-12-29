-- Disposable Café baseline initially has bookings(id) only.
ALTER TABLE public.bookings ADD deleted_at timestamptz, ADD status text,
 ADD payment_status text, ADD configuration_revision uuid,
 ADD configuration_decided_at timestamptz, ADD occupied_until timestamptz,
 ADD paid_cancellation_window_minutes_snapshot int, ADD end_time timestamptz;
CREATE TABLE public.booking_passcodes(booking_id uuid,created_at timestamptz,valid_until timestamptz);
CREATE TABLE public.booking_participants(booking_id uuid, share numeric);
CREATE TABLE public.group_booking_workflows(booking_id uuid, state text);
CREATE TABLE public.booking_price_breakdowns(booking_id uuid, amount numeric);
CREATE TABLE public.booking_payment_refunds(booking_id uuid,original_payment_id uuid REFERENCES public.payments);
CREATE TABLE public.booking_configuration_revisions(revision_number int,event_type text,activates_at timestamptz);
INSERT INTO public.booking_configuration_revisions VALUES(1,'BASELINE','2020-01-01T00:00:00Z');
INSERT INTO public.bookings(id,status,payment_status,end_time)
 SELECT gen_random_uuid(),'COMPLETED','COMPLETED','2019-12-01T00:00:00Z' FROM generate_series(1,18);
INSERT INTO public.booking_passcodes SELECT id,end_time-interval '1 hour',end_time FROM public.bookings WHERE status='COMPLETED';
INSERT INTO public.booking_participants SELECT id,100 FROM public.bookings WHERE status='COMPLETED';
INSERT INTO public.group_booking_workflows SELECT id,'closed' FROM public.bookings WHERE status='COMPLETED';
INSERT INTO public.booking_price_breakdowns SELECT id,100 FROM public.bookings WHERE status='COMPLETED';
INSERT INTO public.payments(customer_id,booking_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at)
 SELECT (SELECT id FROM public.customer_profiles ORDER BY id LIMIT 1),b.id,'BOOKING',100,'PAYHERE',
 gen_random_uuid()::text,s,CASE WHEN s='SUCCESS' THEN b.end_time END
 FROM public.bookings b CROSS JOIN (VALUES ('FAILED'),('SUCCESS')) attempts(s) WHERE b.status='COMPLETED';
