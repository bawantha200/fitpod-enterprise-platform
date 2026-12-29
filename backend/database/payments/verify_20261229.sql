-- Owner inspection only. Run before expansion, after expansion and after cutover.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name,current_setting('neon.branch_id',true) AS branch_id;
SELECT attname,format_type(atttypid,atttypmod) AS data_type
 FROM pg_attribute WHERE attrelid='public.payments'::regclass AND NOT attisdropped
 AND attname IN ('topup_request_key','request_key','topup_cancelled_at','cafe_cancelled_at','cancelled_at')
 ORDER BY attname;
SELECT payment_type,status,count(*) AS attempts,
 count(coalesce(to_jsonb(p)->>'request_key',to_jsonb(p)->>'topup_request_key')) AS keyed,
 count(coalesce(to_jsonb(p)->>'cancelled_at',to_jsonb(p)->>'topup_cancelled_at',to_jsonb(p)->>'cafe_cancelled_at')) AS cancellations
 FROM public.payments p GROUP BY payment_type,status ORDER BY payment_type,status;
SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='payments'
 AND indexname IN ('cafe_one_settlement','payments_customer_topup_request','payments_customer_request');
SELECT relname,reloptions FROM pg_class WHERE oid IN ('public.cafe_order_finance'::regclass,
 'public.cafe_checkout_payments'::regclass);
SELECT payment_status,count(*) FROM public.cafe_order_finance GROUP BY payment_status;
SELECT proname, pg_get_userbyid(proowner) AS owner, prosecdef,
 prosrc LIKE '%p.cafe_cancelled_at IS NOT NULL%' AS old_booking_predicate,
 prosrc LIKE '%p.topup_request_key IS NOT NULL%' AS old_request_predicate,
 prosrc LIKE '%p.topup_cancelled_at IS NOT NULL%' AS old_topup_predicate,
 prosrc LIKE '%p.cancelled_at IS NOT NULL%' AS new_booking_predicate,
 prosrc LIKE '%p.request_key IS NOT NULL%' AS new_request_predicate
 FROM pg_proc WHERE pronamespace='public'::regnamespace
 AND (proname IN ('finish_unsuccessful_topup','m026_retired_ids') OR prosrc ~ '(cafe_cancelled_at|topup_cancelled_at|topup_request_key)');
SELECT rolname,has_any_column_privilege(oid,'public.payments','UPDATE') AS any_payment_update,
 has_function_privilege(oid,to_regprocedure('public.finish_unsuccessful_topup(text,boolean)'),'EXECUTE') AS negative_outcome,
 has_column_privilege(oid,'public.cafe_checkout_payments','cafe_cancelled_at','UPDATE') AS cafe_view_update
 FROM pg_roles WHERE rolname IN ('fitpod_booking_v4','fitpod_cafe_runtime','fitpod_cafe_ledger','fitpod_shared_runtime')
 ORDER BY rolname;
SELECT count(*) AS eligible_bookings FROM public.m026_retired_ids();
SELECT attname,has_column_privilege('fitpod_booking_v4',attrelid,attnum,'INSERT') AS booking_insert
 FROM pg_attribute WHERE attrelid='public.payments'::regclass AND attnum>0 AND NOT attisdropped
 ORDER BY attnum;
ROLLBACK;
