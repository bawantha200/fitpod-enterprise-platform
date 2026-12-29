BEGIN READ ONLY;
DO $target$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true)
    IS DISTINCT FROM 'br-green-sunset-ao1gag58' THEN
    RAISE EXCEPTION 'Unexpected development target';
  END IF;
END;
$target$;
DO $check$
BEGIN
 IF current_setting('server_version_num')::int < 160000 THEN RAISE EXCEPTION 'PostgreSQL 16+ required'; END IF;
 IF to_regrole('fitpod_shared_runtime') IS NULL OR to_regrole('fitpod_cafe_runtime') IS NOT NULL
 OR to_regrole('fitpod_cafe_ledger') IS NOT NULL OR to_regclass('public.cafe_orders_order_number_seq') IS NULL
 OR EXISTS (SELECT FROM public.payments WHERE cafe_order_id IS NOT NULL OR payment_type='CAFE_ORDER')
 OR EXISTS (SELECT FROM public.cafe_promotion_redemptions)
 OR EXISTS (SELECT FROM public.wallet_transactions w JOIN public.cafe_orders o ON w.reference_id=o.id)
 OR EXISTS (SELECT FROM public.cafe_orders o WHERE order_type='PRE_ORDER' AND
 (customer_id IS NULL OR total_amount IS DISTINCT FROM
 (SELECT sum(unit_price*quantity) FROM public.order_items WHERE order_id=o.id)))
 THEN RAISE EXCEPTION 'Review roles, order sequence or existing financial data'; END IF;
END;
$check$;
SELECT order_type,status,count(*) FROM public.cafe_orders GROUP BY 1,2;
SELECT table_name,privilege_type FROM information_schema.role_table_grants
 WHERE grantee='fitpod_shared_runtime' AND table_schema='public'
 AND table_name IN ('order_items','cafe_orders','cafe_order_status_history','payments','wallets','wallet_transactions');
ROLLBACK;
