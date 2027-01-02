-- Disposable PostgreSQL only. Pending owner review. NOT approved for Neon.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR session_user <> 'fitpod_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('neon.branch_id',true) IS NOT NULL THEN
   RAISE EXCEPTION 'Disposable access fixture required';
 END IF;
END $$;
SET LOCAL ROLE fitpod_access_executor;
-- Internal predicates are never granted to a login.
CREATE FUNCTION fitpod_access.eligible(bid uuid, device text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
 SELECT EXISTS (SELECT FROM public.bookings b JOIN public.pods p ON p.id=b.pod_id
 JOIN public.booking_passcodes c ON c.booking_id=b.id
 WHERE b.id=bid AND b.status='CONFIRMED' AND b.payment_status='COMPLETED'
 AND b.cancelled_at IS NULL AND b.deleted_at IS NULL AND p.deleted_at IS NULL
 AND c.status='ACTIVE' AND p.tuya_device_id=device
 AND greatest(b.start_time,c.valid_from,clock_timestamp())<least(b.end_time,c.valid_until))
$$;

CREATE FUNCTION fitpod_access.record_event(pid uuid, kind text, result text, reason text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO fitpod_access.booking_access_events
 (booking_id,provision_id,event_source,event_type,outcome,reason_code,occurred_at)
 SELECT booking_id,id,'WORKER',kind,result,reason,clock_timestamp()
 FROM fitpod_access.booking_access_provisions WHERE id=pid
$$;

-- Same transaction as confirmation only. No historical discovery or re-issuance.
CREATE FUNCTION fitpod_access.enqueue(bid uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE pid uuid;
BEGIN
 INSERT INTO fitpod_access.booking_access_provisions(booking_id,generation,device_reference)
 SELECT b.id,1,p.tuya_device_id FROM public.bookings b JOIN public.pods p ON p.id=b.pod_id
 JOIN public.booking_passcodes c ON c.booking_id=b.id
 WHERE b.id=bid AND c.created_at=transaction_timestamp()
 AND c.passcode_ciphertext IS NOT NULL AND c.passcode_iv IS NOT NULL AND c.passcode_auth_tag IS NOT NULL
 AND fitpod_access.eligible(bid,p.tuya_device_id)
 ON CONFLICT (booking_id,generation) DO NOTHING RETURNING id INTO pid;
 IF FOUND THEN
   PERFORM fitpod_access.record_event(pid,'PROVISION','REQUESTED');
 ELSE
   SELECT id INTO pid FROM fitpod_access.booking_access_provisions WHERE booking_id=bid AND generation=1;
   IF NOT FOUND THEN RAISE EXCEPTION 'Ineligible or historical booking'; END IF;
 END IF;
 RETURN pid;
END $$;

-- Cancellation writes intent even during an active lease. Never lose a pending create identity.
CREATE FUNCTION fitpod_access.cancel(bid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE pid uuid;
BEGIN
 UPDATE fitpod_access.booking_access_provisions SET desired_state='REVOKED',
   provider_state=CASE provider_state WHEN 'REQUESTED' THEN 'NOT_INSTALLED'
     WHEN 'PROVISIONED' THEN 'REVOCATION_PENDING' ELSE provider_state END,
   operation_key=CASE WHEN provider_state='PROVISIONED' THEN gen_random_uuid() ELSE operation_key END,
   attempt_count=CASE WHEN provider_state='PROVISIONED' THEN 0 ELSE attempt_count END,
   next_attempt_at=CASE WHEN provider_state='REQUESTED' THEN NULL ELSE clock_timestamp() END,
   updated_at=clock_timestamp()
 WHERE booking_id=bid AND desired_state='AUTHORIZED'
 AND provider_state NOT IN ('EXPIRED','REVOKED','CREATE_FAILED','NOT_INSTALLED')
 RETURNING id INTO pid;
 IF FOUND THEN PERFORM fitpod_access.record_event(pid,'REVOKE','REQUESTED'); END IF;
END $$;

CREATE FUNCTION fitpod_access.claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r fitpod_access.booking_access_provisions; task text; window_start timestamptz; window_end timestamptz;
BEGIN
 SELECT * INTO r FROM fitpod_access.booking_access_provisions p
 WHERE (lease_until IS NULL OR lease_until<=clock_timestamp()) AND
 (next_attempt_at<=clock_timestamp() OR (desired_state='AUTHORIZED' AND provider_state IN
   ('PROVISIONED','REQUESTED','PROVISIONING','CREATE_UNKNOWN') AND NOT fitpod_access.eligible(booking_id,device_reference)))
 ORDER BY next_attempt_at NULLS FIRST,id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT fitpod_access.eligible(r.booking_id,r.device_reference) THEN
   PERFORM fitpod_access.cancel(r.booking_id);
   SELECT * INTO r FROM fitpod_access.booking_access_provisions WHERE id=r.id;
 END IF;
 IF r.provider_state='NOT_INSTALLED' THEN RETURN NULL; END IF;
 -- Count abandoned leases too. Never discard the unresolved command identity.
 IF r.attempt_count>=8 THEN
   UPDATE fitpod_access.booking_access_provisions SET next_attempt_at=NULL,
     lease_token=NULL,lease_task=NULL,lease_until=NULL,updated_at=clock_timestamp()
   WHERE id=r.id;
   PERFORM fitpod_access.record_event(r.id,
     CASE WHEN r.provider_state LIKE 'REVO%' THEN 'REVOKE' ELSE 'PROVISION' END,
     'UNKNOWN','REVIEW_REQUIRED');
   RETURN jsonb_build_object('review',true,'id',r.id);
 END IF;
 task:=CASE r.provider_state WHEN 'REQUESTED' THEN 'create'
   WHEN 'REVOCATION_PENDING' THEN 'revoke' WHEN 'REVOKE_FAILED' THEN 'revoke'
   WHEN 'PROVISIONING' THEN 'check_create' WHEN 'CREATE_UNKNOWN' THEN 'check_create'
   WHEN 'REVOKING' THEN 'check_revoke' WHEN 'REVOKE_UNKNOWN' THEN 'check_revoke' END;
 IF task IS NULL THEN RAISE EXCEPTION 'Unexpected access state'; END IF;
 IF r.lease_token IS NOT NULL THEN
   PERFORM fitpod_access.record_event(r.id,CASE WHEN task='check_create' THEN 'PROVISION' ELSE 'REVOKE' END,
     'UNKNOWN','LEASE_EXPIRED');
 END IF;
 UPDATE fitpod_access.booking_access_provisions SET lease_task=task,lease_token=gen_random_uuid(),
   lease_until=clock_timestamp()+interval '30 seconds',attempt_count=attempt_count+1,
   provider_state=CASE WHEN task IN ('create','check_create') THEN 'PROVISIONING' ELSE 'REVOKING' END,
   next_attempt_at=clock_timestamp(),updated_at=clock_timestamp()
 WHERE id=r.id RETURNING * INTO r;
 SELECT greatest(b.start_time,c.valid_from),least(b.end_time,c.valid_until) INTO window_start,window_end
 FROM public.bookings b JOIN public.booking_passcodes c ON c.booking_id=b.id WHERE b.id=r.booking_id;
 RETURN jsonb_build_object('id',r.id,'booking',r.booking_id,'generation',r.generation,'device',r.device_reference,
   'operationKey',r.operation_key,'lease',r.lease_token,'task',task,'reference',r.provider_credential_ref,
   'start',floor(extract(epoch from window_start)*1000),'end',floor(extract(epoch from window_end)*1000));
END $$;

CREATE FUNCTION fitpod_access.credential(pid uuid, op uuid, token uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('ciphertext',c.passcode_ciphertext,'iv',c.passcode_iv,'authTag',c.passcode_auth_tag)
 FROM fitpod_access.booking_access_provisions p JOIN public.booking_passcodes c ON c.booking_id=p.booking_id
 WHERE p.id=pid AND p.operation_key=op AND p.lease_token=token AND p.lease_until>clock_timestamp()
 AND p.lease_task='create' AND p.desired_state='AUTHORIZED' AND p.provider_state='PROVISIONING'
 AND fitpod_access.eligible(p.booking_id,p.device_reference)
$$;

CREATE FUNCTION fitpod_access.finish(pid uuid, op uuid, token uuid, outcome text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r fitpod_access.booking_access_provisions; creating boolean; revoked boolean;
 next_state text; reason text; rotate boolean; event_kind text; event_result text;
BEGIN
 SELECT * INTO r FROM fitpod_access.booking_access_provisions WHERE id=pid FOR UPDATE;
 IF NOT FOUND OR r.operation_key IS DISTINCT FROM op OR token IS NULL OR r.lease_token IS DISTINCT FROM token
 OR r.lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'Stale access operation'; END IF;
 creating:=r.provider_state='PROVISIONING';
 revoked:=r.desired_state='REVOKED' OR NOT fitpod_access.eligible(r.booking_id,r.device_reference);
 event_kind:=CASE WHEN creating THEN 'PROVISION' ELSE 'REVOKE' END;
 IF outcome='EXPIRED' AND EXISTS(SELECT FROM public.booking_passcodes WHERE booking_id=r.booking_id
    AND valid_until<=clock_timestamp()) THEN
   next_state:='EXPIRED'; event_kind:='EXPIRE'; event_result:='CONFIRMED'; revoked:=true;
 ELSIF creating AND outcome='PROVISIONED' THEN
   next_state:=CASE WHEN revoked THEN 'REVOCATION_PENDING' ELSE 'PROVISIONED' END;
   event_result:='CONFIRMED';
 ELSIF NOT creating AND outcome='REVOKED' THEN next_state:='REVOKED'; event_result:='CONFIRMED';
 ELSIF (creating AND outcome='PROVISIONING') OR (NOT creating AND outcome='REVOKING') THEN
   next_state:=outcome; event_result:='PENDING';
 ELSIF r.lease_task IN ('create','revoke') AND outcome IN ('REJECTED','NOT_SENT') THEN
   reason:=outcome; event_result:='FAILED';
   next_state:=CASE WHEN NOT creating THEN 'REVOKE_FAILED' WHEN revoked THEN 'NOT_INSTALLED'
                    WHEN outcome='NOT_SENT' THEN 'REQUESTED' ELSE 'CREATE_FAILED' END;
 ELSE
   reason:='UNKNOWN'; event_result:='UNKNOWN';
   next_state:=CASE WHEN creating THEN 'CREATE_UNKNOWN' ELSE 'REVOKE_UNKNOWN' END;
 END IF;
 rotate:=creating AND next_state='REVOCATION_PENDING';
 UPDATE fitpod_access.booking_access_provisions SET provider_state=next_state,
   desired_state=CASE WHEN revoked THEN 'REVOKED' ELSE 'AUTHORIZED' END,
   -- In this fixture the mock's creation key is also its credential handle.
   provider_credential_ref=CASE WHEN creating AND outcome='PROVISIONED' THEN 'mock:'||op ELSE provider_credential_ref END,
   operation_key=CASE WHEN rotate THEN gen_random_uuid() ELSE operation_key END,
   attempt_count=CASE WHEN rotate THEN 0 ELSE attempt_count END,
   next_attempt_at=CASE WHEN rotate THEN clock_timestamp()
     WHEN next_state IN ('PROVISIONING','REVOKING','CREATE_UNKNOWN','REVOKE_UNKNOWN','REQUESTED','REVOKE_FAILED')
       THEN clock_timestamp()+make_interval(secs=>least(attempt_count,60)) END,
   last_verified_at=CASE WHEN event_result='CONFIRMED' THEN clock_timestamp() ELSE last_verified_at END,
   lease_task=NULL,lease_token=NULL,lease_until=NULL,last_error_code=reason,updated_at=clock_timestamp()
 WHERE id=pid;
 PERFORM fitpod_access.record_event(pid,event_kind,event_result,reason);
 RETURN next_state;
END $$;

-- No physical ingestion grant. Only synthetic keypad observations are accepted.
CREATE FUNCTION fitpod_access.mock_event(pid uuid,bid uuid,ref text,granted boolean,at_time timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE written int;
BEGIN
 IF ref IS NULL OR ref !~ '^mock:[a-zA-Z0-9_-]{1,64}$' OR granted IS NULL OR NOT isfinite(at_time)
 THEN RAISE EXCEPTION 'Invalid mock event'; END IF;
 INSERT INTO fitpod_access.booking_access_events(provision_id,booking_id,event_source,event_type,
  outcome,provider_event_ref,occurred_at)
 VALUES(pid,bid,'MOCK','MOCK_KEYPAD',CASE WHEN granted THEN 'CONFIRMED' ELSE 'DENIED' END,ref,at_time)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS written=ROW_COUNT;
 RETURN written=1;
END $$;
-- Only the Booking role can read this projection. No device or operation identifiers.
CREATE FUNCTION fitpod_access.presentation(bid uuid) RETURNS text
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE
   WHEN desired_state='REVOKED' THEN 'REVOKED'
   WHEN provider_state='EXPIRED' THEN 'EXPIRED'
   WHEN NOT fitpod_access.eligible(bid,device_reference) THEN 'REVOKED'
   WHEN provider_state='PROVISIONED' AND provider_credential_ref IS NOT NULL
     AND last_verified_at IS NOT NULL AND lease_token IS NULL AND next_attempt_at IS NULL THEN 'ACTIVE'
   WHEN next_attempt_at IS NULL OR provider_state='CREATE_FAILED' THEN 'REVIEW_REQUIRED'
   WHEN provider_state='CREATE_UNKNOWN' OR last_error_code IS NOT NULL THEN 'TEMPORARY_FAILURE'
   ELSE 'PREPARING' END
 FROM fitpod_access.booking_access_provisions WHERE booking_id=bid AND generation=1
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA fitpod_access FROM PUBLIC;
COMMIT;
