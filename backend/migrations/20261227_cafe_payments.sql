-- Cafe development only. One transaction. Repeat/partial installation aborts.
-- No changes to historical orders, users, memberships or existing constraints.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $guard$
BEGIN
  IF (current_database()='postgres' AND current_user='fitpod_fixture' AND
      inet_server_addr()=inet '127.0.0.1' AND current_setting('neon.branch_id',true) IS NULL) IS NOT TRUE
    AND (current_database()<>'fitpod_db' OR current_setting('neon.branch_id',true)
      IS DISTINCT FROM 'br-green-sunset-ao1gag58') THEN
    RAISE EXCEPTION 'Unexpected development target';
  END IF;
  IF EXISTS (SELECT FROM unnest(ARRAY['order_items','recipe_items','inventory_movements','raw_materials',
      'wallets','wallet_transactions','cafe_order_status_history','cafe_promotion_redemptions',
      'cafe_promotions','cafe_promotion_categories','cafe_promotion_products','cafe_promotion_customers']) n
      WHERE to_regclass('public.'||n) IS NULL) THEN RAISE EXCEPTION 'Missing Cafe prerequisites'; END IF;
END;
$guard$;
LOCK TABLE public.cafe_orders, public.payments IN ACCESS EXCLUSIVE MODE;
DO $compat$
BEGIN
  IF to_regtype('public.cafe_payment_attempts') IS NOT NULL OR EXISTS (
    SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN
      ('cafe_checkout_key','cafe_one_settlement','cafe_ledger_once','cafe_order_finance','cafe_checkout_payments'))
    OR EXISTS (SELECT FROM pg_attribute WHERE NOT attisdropped AND
       ((attrelid='public.cafe_orders'::regclass AND attname IN
        ('checkout_key','checkout_digest','payment_status','payment_reference','paid_at','refunded_at','stock_used'))
        OR (attrelid='public.wallet_transactions'::regclass AND attname='cafe_reference')
        OR (attrelid='public.payments'::regclass AND attname='cafe_cancelled_at'))) THEN
    RAISE EXCEPTION 'Existing or partial Cafe migration detected';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.payments'::regclass
    AND confrelid='public.cafe_orders'::regclass AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (cafe_order_id)%')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.payments'::regclass
       AND contype='c' AND pg_get_constraintdef(oid) LIKE '%CAFE_ORDER%')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.wallet_transactions'::regclass
       AND contype='c' AND pg_get_constraintdef(oid) LIKE '%CREDIT%') THEN
    RAISE EXCEPTION 'Canonical Cafe payments or Wallet credits unsupported';
  END IF;
  IF EXISTS (SELECT FROM public.payments WHERE payment_type='CAFE_ORDER' OR cafe_order_id IS NOT NULL)
    OR EXISTS (SELECT FROM public.wallet_transactions w JOIN public.cafe_orders o ON o.id=w.reference_id)
    OR EXISTS (SELECT FROM public.cafe_promotion_redemptions) THEN
    RAISE EXCEPTION 'Reconcile existing financial or promotion records first';
  END IF;
  IF EXISTS (SELECT FROM public.cafe_orders o WHERE order_type='PRE_ORDER' AND
    (customer_id IS NULL OR total_amount IS DISTINCT FROM
      (SELECT sum(unit_price*quantity) FROM public.order_items WHERE order_id=o.id))) THEN
    RAISE EXCEPTION 'Review historical order identity and totals';
  END IF;
END;
$compat$;

-- Null key on a PRE_ORDER permanently identifies a legacy record.
ALTER TABLE public.cafe_orders ADD COLUMN checkout_key text, ADD COLUMN checkout_digest text,
  ADD CONSTRAINT cafe_checkout_key UNIQUE(customer_id,checkout_key),
  ADD CONSTRAINT cafe_checkout_pair CHECK ((checkout_key IS NULL)=(checkout_digest IS NULL));
ALTER TABLE public.payments ADD COLUMN cafe_cancelled_at timestamptz,
  ADD CONSTRAINT cafe_cancelled_failure CHECK (cafe_cancelled_at IS NULL OR
    (payment_type='CAFE_ORDER' AND status='FAILED'));
CREATE UNIQUE INDEX cafe_one_settlement ON public.payments(cafe_order_id)
  WHERE payment_type='CAFE_ORDER' AND status IN ('PENDING','SUCCESS');

-- Only Cafe rows can be written through this auto-updatable view.
CREATE VIEW public.cafe_checkout_payments WITH (security_barrier=true) AS
 SELECT id,customer_id,cafe_order_id,booking_id,payment_type,amount,payment_gateway,
        merchant_order_id,gateway_transaction_id,status,created_at,paid_at,cafe_cancelled_at
 FROM public.payments WHERE payment_type='CAFE_ORDER' AND booking_id IS NULL AND cafe_order_id IS NOT NULL
   AND merchant_order_id IS NOT NULL
   AND ((payment_gateway='PAYHERE' AND merchant_order_id ~ '^C[WM]-[0-9a-f]{32}$')
     OR (payment_gateway='WALLET' AND merchant_order_id ~ '^CF-[0-9a-f]{32}$'))
   AND (status<>'SUCCESS' OR (paid_at IS NOT NULL AND
     (payment_gateway='WALLET' OR gateway_transaction_id IS NOT NULL)))
 WITH CASCADED CHECK OPTION;

CREATE VIEW public.cafe_order_finance AS
 SELECT o.id AS order_id, o.order_type='PRE_ORDER' AND o.checkout_key IS NULL AS legacy,
        p.id AS payment_id, p.merchant_order_id AS payment_reference, p.paid_at,
        refund.refunded_at, r.discount_amount, r.order_subtotal_amount,
        CASE WHEN o.checkout_key IS NULL THEN NULL
             WHEN p.status='SUCCESS' AND refund.refunded_at IS NOT NULL THEN 'REFUNDED'
             WHEN p.status='SUCCESS' AND p.paid_at IS NOT NULL AND p.merchant_order_id IS NOT NULL
               AND (p.payment_gateway='PAYHERE' AND p.gateway_transaction_id IS NOT NULL
                 OR p.payment_gateway='WALLET' AND EXISTS (
                   SELECT FROM public.wallet_transactions w JOIN public.wallets a ON a.id=w.wallet_id
                   WHERE w.payment_id=p.id AND w.reference_id=o.id AND w.transaction_type='DEDUCTION'
                     AND w.amount=p.amount AND a.customer_id=o.customer_id)) THEN 'PAID'
             WHEN p.status='PENDING' THEN 'PENDING'
             WHEN p.cafe_cancelled_at IS NOT NULL OR o.status='CANCELLED' THEN 'CANCELLED'
             WHEN p.status='FAILED' THEN 'FAILED' ELSE 'PENDING' END AS payment_status
 FROM public.cafe_orders o
 LEFT JOIN LATERAL (SELECT * FROM public.cafe_checkout_payments x
    WHERE x.cafe_order_id=o.id AND x.customer_id=o.customer_id AND x.amount=o.total_amount
    ORDER BY (x.status='SUCCESS') DESC,(x.status='PENDING') DESC,x.created_at DESC,x.id DESC LIMIT 1) p ON true
 LEFT JOIN LATERAL (SELECT min(w.created_at) AS refunded_at FROM public.wallet_transactions w
    JOIN public.wallets a ON a.id=w.wallet_id WHERE w.payment_id=p.id AND w.reference_id=o.id
    AND w.transaction_type='CREDIT' AND w.amount=p.amount AND a.customer_id=o.customer_id) refund ON true
 LEFT JOIN public.cafe_promotion_redemptions r ON r.order_id=o.id;

-- Invoker-only until DBA review. No caller supplies an amount or a wallet ID.
CREATE FUNCTION public.cafe_wallet_entry(target uuid, credit boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $wallet$
DECLARE p public.payments%ROWTYPE; o public.cafe_orders%ROWTYPE; wallet uuid;
BEGIN
  SELECT * INTO STRICT o FROM public.cafe_orders WHERE id=(
    SELECT cafe_order_id FROM public.payments WHERE id=target AND payment_type='CAFE_ORDER') FOR UPDATE;
  SELECT * INTO STRICT p FROM public.payments WHERE id=target AND cafe_order_id=o.id
    AND payment_type='CAFE_ORDER' AND amount=o.total_amount AND customer_id=o.customer_id FOR UPDATE;
  IF o.checkout_key IS NULL OR o.order_type<>'PRE_ORDER'
     OR (p.payment_gateway='WALLET') IS DISTINCT FROM (o.payment_method='wallet') OR credit IS NULL OR EXISTS (
    SELECT FROM public.wallet_transactions WHERE payment_id=p.id AND
      transaction_type=CASE WHEN credit THEN 'CREDIT' ELSE 'DEDUCTION' END) THEN
    RAISE EXCEPTION 'Invalid or duplicate Cafe ledger entry';
  END IF;
  IF credit THEN
    IF o.status NOT IN ('REJECTED','CANCELLED') OR p.status<>'SUCCESS' OR p.paid_at IS NULL OR
       (p.payment_gateway='PAYHERE' AND p.gateway_transaction_id IS NULL) OR
       (p.payment_gateway='WALLET' AND NOT EXISTS (SELECT FROM public.wallet_transactions
        WHERE payment_id=p.id AND reference_id=o.id AND amount=p.amount AND transaction_type='DEDUCTION')) THEN
      RAISE EXCEPTION 'Missing settlement evidence';
    END IF;
    INSERT INTO public.wallets(customer_id,balance) VALUES (p.customer_id,p.amount)
      ON CONFLICT (customer_id) DO UPDATE SET balance=wallets.balance+EXCLUDED.balance,updated_at=now()
      RETURNING id INTO wallet;
  ELSE
    IF p.status<>'PENDING' OR p.payment_gateway<>'WALLET' OR o.status<>'PENDING' THEN
      RAISE EXCEPTION 'Invalid Cafe debit';
    END IF;
    UPDATE public.wallets SET balance=balance-p.amount,updated_at=now()
      WHERE customer_id=p.customer_id AND balance>=p.amount RETURNING id INTO wallet;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  INSERT INTO public.wallet_transactions(wallet_id,payment_id,reference_id,amount,transaction_type,description)
    VALUES(wallet,p.id,o.id,p.amount,CASE WHEN credit THEN 'CREDIT' ELSE 'DEDUCTION' END,
      (CASE WHEN credit THEN 'Cafe refund #' ELSE 'Cafe order #' END)||o.order_number);
  RETURN true;
END;
$wallet$;
COMMIT;
