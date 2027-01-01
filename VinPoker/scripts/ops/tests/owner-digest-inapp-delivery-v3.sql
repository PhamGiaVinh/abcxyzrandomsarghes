-- Failure-path qualification with the actual enabled push trigger and pg_net absent.
-- Never disable/replace the trigger, add a network stub, or call this a delivery success.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_min_messages=error;
DO $$ BEGIN
  IF current_database() !~ '^vinpoker_digest_delivery_' OR current_user<>'postgres'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'delivery_test_target_rejected';END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.notifications'::regclass
    AND tgname='trg_dispatch_push' AND tgenabled='O') THEN RAISE EXCEPTION 'actual_push_trigger_required';END IF;
END $$;
DO $test$
DECLARE c uuid:='d1a10000-0000-4000-8000-000000000002';
  next_owner uuid:='2bb06de1-61a4-46f4-8aff-ba1dcffd4c72';owner_now uuid;
  before_notices bigint;x jsonb;denied boolean;
BEGIN
  SELECT count(*) INTO before_notices FROM public.notifications;
  x:=private.deliver_owner_digest_inapp_v3();
  IF (x->>'processed')::integer<>0 THEN RAISE EXCEPTION 'default_off_delivery_attempted';END IF;
  UPDATE private.owner_digest_settings_v3 SET notifications_enabled=true WHERE club_id=c;
  SELECT owner_id INTO owner_now FROM public.clubs WHERE id=c;
  x:=private.deliver_owner_digest_inapp_v3();
  IF (x->>'failed')::integer<>1 OR (x->>'created')::integer<>0 THEN RAISE EXCEPTION 'actual_trigger_failure_not_contained';END IF;
  IF NOT EXISTS(SELECT 1 FROM private.owner_digest_delivery_attempts_v3 WHERE club_id=c AND recipient_id=owner_now
    AND status='FAILED' AND notification_id IS NULL AND reason_code='NOTIFICATION_WRITE_UNAVAILABLE') THEN
    RAISE EXCEPTION 'failure_receipt_missing_or_wrong_recipient';END IF;
  IF EXISTS(SELECT 1 FROM private.owner_digest_delivery_attempts_v3 WHERE club_id<>c)
    OR (SELECT count(*) FROM public.notifications)<>before_notices THEN RAISE EXCEPTION 'partial_or_cross_club_notification';END IF;
  x:=private.deliver_owner_digest_inapp_v3();
  IF (x->>'processed')::integer<>0 THEN RAISE EXCEPTION 'delivery_retry_not_throttled';END IF;
  UPDATE public.clubs SET owner_id=next_owner WHERE id=c;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-02',gen_random_uuid(),'manual');
  IF x->>'status'<>'created' THEN RAISE EXCEPTION 'owned_second_source_not_created';END IF;
  x:=private.deliver_owner_digest_inapp_v3();
  IF (x->>'failed')::integer<>1 OR NOT EXISTS(SELECT 1 FROM private.owner_digest_delivery_attempts_v3
    WHERE club_id=c AND recipient_id=next_owner AND status='FAILED') THEN RAISE EXCEPTION 'current_owner_not_rechecked';END IF;
  IF (SELECT count(*) FROM public.notifications)<>before_notices THEN RAISE EXCEPTION 'notification_survived_failed_trigger';END IF;
  denied:=false;
  BEGIN UPDATE private.owner_digest_delivery_attempts_v3 SET reason_code='changed';
  EXCEPTION WHEN raise_exception THEN denied:=true;END;
  IF NOT denied OR has_function_privilege('service_role','private.deliver_owner_digest_inapp_v3()','EXECUTE') THEN
    RAISE EXCEPTION 'delivery_history_or_entry_permissions';END IF;
END $test$;
SELECT jsonb_build_object('safeSqlstates',jsonb_agg(DISTINCT error_sqlstate),'attempts',count(*))
  FROM private.owner_digest_delivery_attempts_v3;
SELECT 'DIGEST_DELIVERY_NATIVE_FAIL_CLOSED_PASS_NOT_DELIVERED';
ROLLBACK;
