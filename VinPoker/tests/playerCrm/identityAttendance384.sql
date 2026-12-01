-- Isolated existing-schema TEST fixture; all writes roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $test$
DECLARE f jsonb:=current_setting('vinpoker.test.crm_fixture')::jsonb;before_report jsonb;after_report jsonb;
 a jsonb;b jsonb;intent jsonb;request uuid:=gen_random_uuid();reply jsonb;saved jsonb;before_facts text;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_e08_crm384_%' THEN RAISE EXCEPTION 'crm384_isolated_test_only'; END IF;
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_registrations t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.club_members t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t)
 )::text) INTO before_facts;
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 before_report:=public.get_owner_player_crm_v1((f->>'club')::uuid,'',0,100);
 IF before_report->'totals'->>'played_entries'<>'5' OR before_report->'totals'->>'played_people'<>'5'
 THEN RAISE EXCEPTION 'five_preexisting_received_seats_required: %',before_report->'totals'; END IF;
 a:=before_report->'people'->0;b:=before_report->'people'->1;
 intent:=jsonb_build_object('club_id',f->>'club','source_key',a->>'person_key','target_key',b->>'person_key',
  'source_hash',a->>'identity_hash','target_hash',b->>'identity_hash','reason','TEST same person; preserve source history');
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent,'merge');
 IF reply->>'status'<>'merged' OR reply->>'actor_id'<>f->>'owner' OR reply->'intent' IS DISTINCT FROM intent
 THEN RAISE EXCEPTION 'merge_not_bound: %',reply; END IF;
 saved:=reply;
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent,'read');
 IF reply IS DISTINCT FROM saved THEN RAISE EXCEPTION 'lost_ack_changed_receipt'; END IF;
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent,'merge');
 IF reply IS DISTINCT FROM saved THEN RAISE EXCEPTION 'duplicate_merge_changed_receipt'; END IF;
 IF (SELECT count(*) FROM private.player_crm_merges_v1 WHERE request_id=request)<>1 THEN RAISE EXCEPTION 'duplicate_merge_event'; END IF;
 after_report:=public.get_owner_player_crm_v1((f->>'club')::uuid,'',0,100);
 IF after_report->'totals'->>'played_people'<>'4' OR after_report->'totals'->>'played_entries'<>'5'
  OR after_report->'totals'->'played_parents' IS DISTINCT FROM before_report->'totals'->'played_parents'
  OR after_report->'totals'->'played_flights' IS DISTINCT FROM before_report->'totals'->'played_flights'
 THEN RAISE EXCEPTION 'merge_recount_wrong: %',after_report->'totals'; END IF;
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,gen_random_uuid(),intent,'merge');
 IF reply->>'status'<>'rejected' OR reply->>'error'<>'merge_context_changed' THEN RAISE EXCEPTION 'stale_merge_not_rejected: %',reply; END IF;
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent||jsonb_build_object('reason','changed'),'read');
 IF reply->>'error'<>'IDEMPOTENCY_CONFLICT' THEN RAISE EXCEPTION 'changed_intent_replay'; END IF;
 request:=gen_random_uuid();reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent,'cancel');
 IF reply->>'status'<>'cancelled' THEN RAISE EXCEPTION 'cancel_missing_merge'; END IF;
 reply:=public.resolve_player_crm_merge_v1((f->>'owner')::uuid,request,intent,'merge');
 IF reply->>'status'<>'cancelled' THEN RAISE EXCEPTION 'late_merge_escaped_tombstone'; END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'floor',true);
 reply:=public.get_owner_player_crm_v1((f->>'club')::uuid,'',0,25);
 IF reply->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'floor_read_private_crm'; END IF;
 reply:=public.resolve_player_crm_merge_v1((f->>'floor')::uuid,gen_random_uuid(),intent,'merge');
 IF reply->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'floor_merged_profiles'; END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'cashier',true);
 reply:=public.get_owner_player_crm_v1((f->>'club')::uuid,'',0,25);
 IF reply->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'cashier_read_private_crm'; END IF;
 BEGIN
  DELETE FROM private.player_crm_merges_v1 WHERE request_id=(saved->>'request_id')::uuid;
  RAISE EXCEPTION 'merge_audit_mutable';
 EXCEPTION WHEN check_violation THEN NULL;END;
 IF before_facts IS DISTINCT FROM (SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_registrations t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.club_members t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t)
 )::text)) THEN RAISE EXCEPTION 'crm_merge_rewrote_source_facts'; END IF;
 RAISE NOTICE 'PASS CRM merge: owner-only; receipt replay; unique audit; deduplicated people; conserved entries/parents/flights; stale hash; tombstone; Floor/Cashier denied; immutable audit; all source facts unchanged';
END $test$;
ROLLBACK;
