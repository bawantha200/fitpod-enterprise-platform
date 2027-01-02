BEGIN READ ONLY;
DO $verify$
BEGIN
  IF (SELECT count(*) FROM pg_constraint
      WHERE conrelid='public.payments'::regclass AND convalidated
        AND conname IN ('payments_status_check','payments_cancelled_evidence','payments_expired_evidence')) <> 3
     OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.payments'::regclass
       AND tgname='guard_payment_lifecycle' AND tgenabled IN ('O','A'))
     OR EXISTS (SELECT FROM public.payments WHERE status NOT IN ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED'))
  THEN RAISE EXCEPTION 'Payment lifecycle constraints or trigger are not active'; END IF;

  IF NOT has_function_privilege('fitpod_booking_v4','public.cancel_payhere_booking_payment(uuid)','EXECUTE')
     OR has_function_privilege('fitpod_cafe_runtime','public.cancel_payhere_booking_payment(uuid)','EXECUTE')
     OR NOT has_function_privilege('fitpod_booking_v4','public.finish_unsuccessful_topup(text,boolean)','EXECUTE')
     OR has_function_privilege('fitpod_cafe_runtime','public.finish_unsuccessful_topup(text,boolean)','EXECUTE')
     OR NOT has_function_privilege('fitpod_booking_v4','public.record_payhere_payment_review(text,text,numeric,text)','EXECUTE')
     OR NOT has_function_privilege('fitpod_cafe_runtime','public.record_payhere_payment_review(text,text,numeric,text)','EXECUTE')
     OR has_table_privilege('fitpod_booking_v4','public.payhere_payment_review','SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('fitpod_cafe_runtime','public.payhere_payment_review','SELECT,INSERT,UPDATE,DELETE')
  THEN RAISE EXCEPTION 'Payment lifecycle runtime grants differ from the reviewed scope'; END IF;
END $verify$;
SELECT payment_type, status, count(*) FROM public.payments GROUP BY payment_type,status ORDER BY payment_type,status;
COMMIT;
