-- DBA REVIEW ONLY. Do not install as an automatic migration.
-- Prerequisites: two NEW provisioned roles, no memberships or pre-existing grants.
-- fitpod_cafe_runtime is the dedicated login. fitpod_cafe_ledger is NOLOGIN.
-- Run as an authorized schema administrator, never as either application identity.
-- Deliberately rolls back unless the owner approves and changes the final statement.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
  IF current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true)
    IS DISTINCT FROM 'br-green-sunset-ao1gag58' OR
    (SELECT count(*) FROM pg_roles r WHERE rolname IN ('fitpod_cafe_runtime','fitpod_cafe_ledger')
       AND rolcanlogin=(rolname='fitpod_cafe_runtime')
       AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
       AND NOT has_schema_privilege(r.oid,'public','CREATE')
       AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid))<>2
    THEN RAISE EXCEPTION 'Wrong branch or unsafe Cafe roles'; END IF;
  IF EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND
      c.relname IN ('payments','wallets','wallet_transactions') AND
      (has_any_column_privilege('fitpod_cafe_runtime',c.oid,'INSERT,UPDATE')
       OR has_table_privilege('fitpod_cafe_runtime',c.oid,'DELETE,TRUNCATE,TRIGGER')))
    THEN RAISE EXCEPTION 'Runtime already has direct financial writes'; END IF;
END;
$guard$;
GRANT USAGE ON SCHEMA public TO fitpod_cafe_runtime, fitpod_cafe_ledger;
-- Only the non-login function owner can alter balances. No role is granted membership.
GRANT SELECT ON public.payments, public.cafe_orders, public.wallets, public.wallet_transactions TO fitpod_cafe_ledger;
-- Required for SELECT FOR UPDATE (no changes to these columns by the function).
GRANT UPDATE (cafe_cancelled_at) ON public.payments TO fitpod_cafe_ledger;
GRANT UPDATE (updated_at) ON public.cafe_orders TO fitpod_cafe_ledger;
GRANT INSERT (customer_id,balance), UPDATE (balance,updated_at) ON public.wallets TO fitpod_cafe_ledger;
GRANT INSERT (wallet_id,payment_id,reference_id,amount,transaction_type,description)
  ON public.wallet_transactions TO fitpod_cafe_ledger;
REVOKE ALL ON FUNCTION public.cafe_wallet_entry(uuid,boolean) FROM PUBLIC;
ALTER FUNCTION public.cafe_wallet_entry(uuid,boolean) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION public.cafe_wallet_entry(uuid,boolean) SECURITY DEFINER;
GRANT EXECUTE ON FUNCTION public.cafe_wallet_entry(uuid,boolean) TO fitpod_cafe_runtime;
-- PostgreSQL requires CREATE for the new owner during transfer only.
GRANT CREATE ON SCHEMA public TO fitpod_cafe_ledger;
ALTER FUNCTION public.cafe_wallet_entry(uuid,boolean) OWNER TO fitpod_cafe_ledger;
REVOKE CREATE ON SCHEMA public FROM fitpod_cafe_ledger;

-- Only the server-side Cafe login may write the checked Cafe-only view.
GRANT SELECT ON public.cafe_order_finance,public.cafe_checkout_payments TO fitpod_cafe_runtime;
GRANT INSERT (customer_id,cafe_order_id,booking_id,payment_type,amount,payment_gateway,
  merchant_order_id,status,created_at), UPDATE (status,paid_at,gateway_transaction_id,cafe_cancelled_at)
  ON public.cafe_checkout_payments TO fitpod_cafe_runtime;
GRANT SELECT (id,name,email) ON public.users TO fitpod_cafe_runtime;
GRANT SELECT (id,user_id,phone) ON public.customer_profiles TO fitpod_cafe_runtime;
GRANT SELECT (id,user_id) ON public.staff_profiles TO fitpod_cafe_runtime;
GRANT SELECT,INSERT,UPDATE (status,updated_at) ON public.cafe_orders TO fitpod_cafe_runtime;
GRANT SELECT,INSERT ON public.order_items,public.cafe_order_status_history TO fitpod_cafe_runtime;
-- Check the deployed identity sequence name before approval.
GRANT USAGE ON SEQUENCE public.cafe_orders_order_number_seq TO fitpod_cafe_runtime;
-- FOR SHARE requires UPDATE authority on at least one column.
GRANT SELECT,UPDATE (updated_at) ON public.cafe_items,public.cafe_categories TO fitpod_cafe_runtime;
GRANT SELECT ON public.cafe_promotions,public.cafe_promotion_products,
  public.cafe_promotion_customers,public.cafe_promotion_categories, public.recipe_items TO fitpod_cafe_runtime;
GRANT SELECT,INSERT,UPDATE (redemption_state,redeemed_at,released_at,updated_at)
  ON public.cafe_promotion_redemptions TO fitpod_cafe_runtime;
GRANT SELECT (id,current_quantity,is_active),UPDATE (current_quantity) ON public.raw_materials TO fitpod_cafe_runtime;
GRANT SELECT (material_id,quantity,reference,kind), INSERT (legacy_id,material_id,kind,reference,occurred_at,
  quantity,detail,source_occurred_at,source_schema,source_table,source_timezone)
  ON public.inventory_movements TO fitpod_cafe_runtime;
-- Coordinate cutover with every existing writer before approving this section.
-- Shared readers retain SELECT. No change to Booking or Staff permissions.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.cafe_orders,public.order_items,
  public.cafe_order_status_history FROM fitpod_shared_runtime;
ROLLBACK;
