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
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cafe_wallet_entry(uuid,boolean)'::regprocedure
 AND prosecdef AND proowner='fitpod_cafe_ledger'::regrole)
 OR NOT has_function_privilege('fitpod_cafe_runtime','public.cafe_wallet_entry(uuid,boolean)','EXECUTE')
 OR has_function_privilege('fitpod_shared_runtime','public.cafe_wallet_entry(uuid,boolean)','EXECUTE')
 OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN
 ('payments','wallets','wallet_transactions') AND (has_any_column_privilege('fitpod_cafe_runtime',oid,'INSERT,UPDATE')
 OR has_table_privilege('fitpod_cafe_runtime',oid,'DELETE,TRUNCATE,TRIGGER')))
 OR EXISTS (SELECT FROM pg_auth_members WHERE member IN ('fitpod_cafe_ledger'::regrole,'fitpod_cafe_runtime'::regrole)
    OR (roleid IN ('fitpod_cafe_ledger'::regrole,'fitpod_cafe_runtime'::regrole) AND (inherit_option OR set_option)))
 OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN
 ('cafe_orders','order_items','cafe_order_status_history') AND (has_any_column_privilege('fitpod_shared_runtime',oid,'INSERT,UPDATE')
 OR has_table_privilege('fitpod_shared_runtime',oid,'DELETE,TRUNCATE')))
 OR EXISTS (SELECT FROM public.cafe_order_finance WHERE legacy AND payment_status IS NOT NULL)
 THEN RAISE EXCEPTION 'Unsafe permissions or legacy settlement'; END IF;
END;
$check$;
SELECT legacy,payment_status,count(*) FROM public.cafe_order_finance GROUP BY 1,2;
ROLLBACK;
