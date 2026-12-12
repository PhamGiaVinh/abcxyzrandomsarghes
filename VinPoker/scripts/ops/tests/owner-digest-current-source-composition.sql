-- Native SQL boundary/reconciliation test on an owned disposable combined catalog.
-- Claims below test the database boundary; they are not genuine Auth/HTTP evidence.
-- Reuses existing paid FNB orders; all report writes are rolled back, no payment replay.
\set ON_ERROR_STOP on
BEGIN;
DO $target$
BEGIN
 IF current_database() !~ '^vinpoker_digest_publisher_current_' OR current_user<>'postgres'
  OR EXISTS(SELECT 1 FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')) THEN
  RAISE EXCEPTION 'digest_current_test_target_rejected';END IF;
END $target$;
CREATE TEMP TABLE digest_current_inputs(club_id uuid);
INSERT INTO digest_current_inputs VALUES(:'club_id');
DO $tests$
DECLARE club uuid; owner_actor uuid; business_day date; expected_net numeric; actual_net numeric;
 request_id uuid; first_result jsonb; second_result jsonb; envelope jsonb; snapshot_id uuid;
 day_count integer:=0; denied boolean;
BEGIN
 SELECT club_id INTO STRICT club FROM digest_current_inputs;
 SELECT owner_id INTO STRICT owner_actor FROM public.clubs WHERE id=club;
 IF owner_actor IS NULL THEN RAISE EXCEPTION 'digest_current_test_owner_missing';END IF;
 IF EXISTS(SELECT 1 FROM private.owner_digest_snapshots_v3 WHERE club_id=club) THEN
  RAISE EXCEPTION 'digest_current_test_requires_unused_club';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure),chr(13),''))
   <>'8b046658652f7b578f15817a6914a480'
  OR md5(replace(pg_get_functiondef('public.fnb_cancel_order(uuid,text)'::regprocedure),chr(13),''))
   <>'4938151ac3defa49bba60c13f83f9504' THEN RAISE EXCEPTION 'digest_current_writer_changed';END IF;
 FOR business_day IN
  SELECT DISTINCT (paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh'-interval '6 hours')::date
  FROM public.fnb_orders WHERE club_id=club AND paid_at IS NOT NULL AND NOT is_comp
 LOOP
  day_count:=day_count+1;
  SELECT coalesce(sum(amount),0) INTO expected_net FROM (
   SELECT subtotal_vnd::numeric AS amount FROM public.fnb_orders
    WHERE club_id=club AND NOT is_comp
     AND paid_at >= (business_day+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'
     AND paid_at < ((business_day+1)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'
   UNION ALL
   SELECT -subtotal_vnd::numeric FROM public.fnb_orders
    WHERE club_id=club AND NOT is_comp AND status='cancelled' AND paid_at IS NOT NULL
     AND cancelled_at >= (business_day+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'
     AND cancelled_at < ((business_day+1)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'
  ) source_events;
  request_id:=gen_random_uuid();
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  first_result:=public.generate_owner_daily_digest_v3(club,business_day,request_id,'manual');
  IF first_result->>'status' IS DISTINCT FROM 'created' THEN
   RAISE EXCEPTION 'digest_current_publication_failed: %',first_result;END IF;
  snapshot_id:=(first_result->>'artifactId')::uuid;
  SELECT (facts#>>'{metrics,fnb_net_revenue_vnd,value}')::numeric INTO STRICT actual_net
   FROM private.owner_digest_snapshots_v3 WHERE artifact_id=snapshot_id;
  IF actual_net IS DISTINCT FROM expected_net OR NOT EXISTS(
   SELECT 1 FROM public.owner_daily_digest_reports WHERE artifact_id=snapshot_id
    AND fnb_net_revenue_vnd=expected_net AND calculation_version='owner-digest-source-v3') THEN
   RAISE EXCEPTION 'digest_current_fnb_reconciliation_failed';END IF;
  second_result:=public.generate_owner_daily_digest_v3(club,business_day,request_id,'manual');
  IF second_result IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'digest_current_retry_changed_receipt';END IF;
  second_result:=public.generate_owner_daily_digest_v3(club,business_day,gen_random_uuid(),'manual');
  IF second_result->>'status' IS DISTINCT FROM 'unchanged'
   OR (second_result->>'artifactId')::uuid<>snapshot_id
   OR (SELECT count(*) FROM private.owner_digest_outbox_v3 WHERE artifact_id=snapshot_id)<>1 THEN
   RAISE EXCEPTION 'digest_current_duplicate_publication';END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',owner_actor)::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  envelope:=public.get_owner_daily_digest_v3(club,business_day,snapshot_id);
  IF envelope->>'version'<>'owner-digest-read-v3'
   OR (envelope#>>'{artifact,artifact_id}')::uuid IS DISTINCT FROM snapshot_id
   OR (envelope#>>'{artifact,content_payload,metrics,fnb_net_revenue_vnd,value}')::numeric IS DISTINCT FROM expected_net THEN
   RAISE EXCEPTION 'digest_current_owner_receiver_mismatch';END IF;
  denied:=false;
  BEGIN PERFORM public.generate_owner_daily_digest_v3(club,business_day,gen_random_uuid(),'manual');
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'digest_current_owner_generator_allowed';END IF;
  PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('request.jwt.claim.sub'))::text,true);
  denied:=false;
  BEGIN PERFORM public.get_owner_daily_digest_v3(club,business_day,snapshot_id);
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'digest_current_foreign_read_allowed';END IF;
 END LOOP;
 IF day_count=0 THEN RAISE EXCEPTION 'digest_current_no_actual_paid_fnb_source';END IF;
 RAISE NOTICE 'DIGEST_CURRENT_EXISTING_FNB_OWNER_READ_RETRY_FOREIGN_DENIAL_PASS days=%',day_count;
END $tests$;
ROLLBACK;
