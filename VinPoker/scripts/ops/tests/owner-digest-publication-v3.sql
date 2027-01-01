-- Owned native SQL fixtures only; not genuine Auth, HTTP, scheduler or browser proof.
\set ON_ERROR_STOP on
BEGIN;
DO $target$
BEGIN
  IF current_database() !~ '^vinpoker_digest_publisher_' OR current_user<>'postgres'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN
    RAISE EXCEPTION 'digest_publication_test_target_rejected';
  END IF;
END $target$;
CREATE TEMP TABLE publication_inputs(club_id uuid);
INSERT INTO publication_inputs VALUES(:'club_id');
DO $tests$
DECLARE c uuid; req uuid:=gen_random_uuid(); x jsonb;y jsonb; a uuid;
  s private.owner_digest_snapshots_v3%ROWTYPE; denied boolean;
BEGIN
  SELECT club_id INTO c FROM publication_inputs;
  IF EXISTS(SELECT 1 FROM private.owner_digest_snapshots_v3 WHERE club_id=c) THEN
    RAISE EXCEPTION 'requires_unused_owned_club';
  END IF;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  denied:=false;
  BEGIN PERFORM public.generate_owner_daily_digest_v3(c,'2026-09-01',req,'manual');
  EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'nonservice_generator_allowed'; END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-01',req,'scheduled');
  IF x->>'error' IS DISTINCT FROM 'schedule_disabled' THEN RAISE EXCEPTION 'schedule_default_not_disabled';END IF;
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-01',req,'manual');
  IF x->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'create_failed:%',x;END IF;
  a:=(x->>'artifactId')::uuid;
  SELECT * INTO STRICT s FROM private.owner_digest_snapshots_v3 WHERE artifact_id=a;
  IF s.generated_at<(s.facts->>'sourceAsOf')::timestamptz THEN RAISE EXCEPTION 'generated_at_precedes_source_capture';END IF;
  IF s.source_hash<>encode(sha256(convert_to((s.facts-'sourceAsOf')::text,'UTF8')),'hex') THEN RAISE EXCEPTION 'hash_mismatch';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.owner_daily_digest_reports WHERE artifact_id=a AND content_sha256=s.source_hash)
    OR (SELECT count(*) FROM private.owner_digest_outbox_v3 WHERE artifact_id=a)<>1 THEN RAISE EXCEPTION 'publication_incomplete';END IF;
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-01',req,'manual');
  IF x IS DISTINCT FROM y THEN RAISE EXCEPTION 'request_retry_changed_result';END IF;
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-02',req,'manual');
  IF y->>'error' IS DISTINCT FROM 'idempotency_conflict' THEN RAISE EXCEPTION 'nonce_conflict_not_rejected';END IF;
  PERFORM set_config('TimeZone','Pacific/Honolulu',true);
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-01',gen_random_uuid(),'manual');
  IF y->>'status' IS DISTINCT FROM 'unchanged' OR (y->>'artifactId')::uuid<>a THEN RAISE EXCEPTION 'timezone_or_retry_created_duplicate';END IF;
  IF (SELECT count(*) FROM private.owner_digest_outbox_v3 WHERE artifact_id=a)<>1 THEN RAISE EXCEPTION 'duplicate_outbox';END IF;
  denied:=false;
  BEGIN UPDATE public.owner_daily_digest_reports SET generated_at=generated_at WHERE artifact_id=a;
  EXCEPTION WHEN raise_exception THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'report_update_allowed';END IF;
  denied:=false;
  BEGIN DELETE FROM private.owner_digest_snapshots_v3 WHERE artifact_id=a;
  EXCEPTION WHEN raise_exception THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'snapshot_delete_allowed';END IF;
  IF has_table_privilege('service_role','public.owner_daily_digest_reports','UPDATE')
    OR has_table_privilege('service_role','public.owner_daily_digest_reports','DELETE')
    OR has_table_privilege('service_role','public.owner_daily_digest_reports','TRUNCATE') THEN
    RAISE EXCEPTION 'service_history_write_grant';END IF;
  req:=gen_random_uuid();
  x:=public.generate_owner_daily_digest_v3(c,(current_date+365),req,'manual');
  IF x->>'status' IS DISTINCT FROM 'failed' THEN RAISE EXCEPTION 'future_source_not_failed';END IF;
  y:=public.generate_owner_daily_digest_v3(c,(current_date+365),req,'manual');
  IF x IS DISTINCT FROM y THEN RAISE EXCEPTION 'failed_retry_changed_result';END IF;
  IF (SELECT count(*) FROM private.owner_digest_snapshots_v3 WHERE club_id=c)<>1 THEN RAISE EXCEPTION 'failed_run_created_snapshot';END IF;
  RAISE NOTICE 'DIGEST_PUBLICATION_NATIVE_CORE_PASS';
END $tests$;
-- Inject a test-only failure at the last write. Actual integrity guards stay enabled.
ALTER TABLE private.owner_digest_outbox_v3 ADD CONSTRAINT publication_test_outbox_failure CHECK(false) NOT VALID;
DO $atomicity$
DECLARE c uuid;req uuid:=gen_random_uuid();x jsonb;y jsonb;before_count bigint;
BEGIN
  SELECT club_id INTO c FROM publication_inputs;
  SELECT count(*) INTO before_count FROM public.owner_daily_digest_reports;
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-02',req,'manual');
  IF x->>'status' IS DISTINCT FROM 'failed' OR x->>'error' IS DISTINCT FROM 'source_unavailable' THEN
    RAISE EXCEPTION 'outbox_failure_not_contained:%',x;END IF;
  IF EXISTS(SELECT 1 FROM private.owner_digest_snapshots_v3 WHERE club_id=c AND business_date='2026-09-02')
    OR (SELECT count(*) FROM public.owner_daily_digest_reports)<>before_count THEN
    RAISE EXCEPTION 'partial_publication_survived_failure';END IF;
  ALTER TABLE private.owner_digest_outbox_v3 DROP CONSTRAINT publication_test_outbox_failure;
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-02',req,'manual');
  IF x IS DISTINCT FROM y THEN RAISE EXCEPTION 'failed_nonce_reexecuted_after_recovery';END IF;
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-02',gen_random_uuid(),'manual');
  IF y->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'fresh_request_did_not_recover';END IF;
  RAISE NOTICE 'DIGEST_PUBLICATION_NATIVE_ATOMICITY_PASS';
END $atomicity$;
DO $revision$
DECLARE c uuid;x jsonb;y jsonb;z jsonb;
BEGIN
  SELECT club_id INTO c FROM publication_inputs;
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-03',gen_random_uuid(),'manual');
  UPDATE private.owner_digest_settings_v3 SET effective_timezone='UTC' WHERE club_id=c;
  y:=public.generate_owner_daily_digest_v3(c,'2026-09-03',gen_random_uuid(),'manual');
  UPDATE private.owner_digest_settings_v3 SET effective_timezone='Asia/Ho_Chi_Minh' WHERE club_id=c;
  z:=public.generate_owner_daily_digest_v3(c,'2026-09-03',gen_random_uuid(),'manual');
  IF x->>'status'<>'created' OR y->>'status'<>'created' OR z->>'status'<>'created'
    OR (z->>'revision')::integer<>3 OR z->>'sourceHash' IS DISTINCT FROM x->>'sourceHash'
    OR z->>'artifactId'=x->>'artifactId' THEN
    RAISE EXCEPTION 'reverted_source_must_publish_new_latest_revision';END IF;
  RAISE NOTICE 'DIGEST_PUBLICATION_NATIVE_REVISION_PASS';
END $revision$;
DO $availability$
DECLARE c uuid;player uuid;t uuid:=gen_random_uuid();x jsonb;f jsonb;row_value record;
BEGIN
  SELECT club_id INTO c FROM publication_inputs;
  SELECT owner_id INTO STRICT player FROM public.clubs WHERE id=c;
  INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,service_fee_amount)
    VALUES(t,c,'TEST publication unavailable price','live','registering','2026-09-04 06:00 Asia/Ho_Chi_Minh',100000,10000,2000);
  INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,confirmed_at)
    VALUES(t,player,c,100000,100000,'TEST-publish-legacy-'||gen_random_uuid(),'confirmed','2026-09-04 07:00 Asia/Ho_Chi_Minh');
  x:=public.generate_owner_daily_digest_v3(c,'2026-09-04',gen_random_uuid(),'manual');
  IF x->>'status' IS DISTINCT FROM 'created' THEN RAISE EXCEPTION 'unavailable_publication_failed:%',x;END IF;
  SELECT facts INTO STRICT f FROM private.owner_digest_snapshots_v3 WHERE artifact_id=(x->>'artifactId')::uuid;
  SELECT rake_retained_vnd,service_fee_vnd,registrations INTO STRICT row_value
    FROM public.owner_daily_digest_reports WHERE artifact_id=(x->>'artifactId')::uuid;
  IF f#>>'{metrics,rake_retained_vnd,state}' IS DISTINCT FROM 'UNAVAILABLE'
    OR f#>>'{metrics,service_fee_vnd,state}' IS DISTINCT FROM 'UNAVAILABLE'
    OR row_value.rake_retained_vnd IS NOT NULL OR row_value.service_fee_vnd IS NOT NULL
    OR row_value.registrations<>1 THEN RAISE EXCEPTION 'unavailable_became_zero_or_lost_known_count';END IF;
  RAISE NOTICE 'DIGEST_PUBLICATION_NATIVE_AVAILABILITY_PASS';
END $availability$;
ROLLBACK;
