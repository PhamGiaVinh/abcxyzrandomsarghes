-- Run only on an isolated TEST clone with vinpoker.test.arrival_fixture set.
-- Fixture: actor, peer, cashier, club, tour, payload, otherPayload.
-- All writes, including operation receipts, roll back. No money/chip writes.
BEGIN;
SET LOCAL statement_timeout='20s';
DO $test$
DECLARE f jsonb:=current_setting('vinpoker.test.arrival_fixture')::jsonb;
 p jsonb:=f->'payload'; actor uuid:=(f->>'actor')::uuid;
 request uuid:=gen_random_uuid(); result jsonb; first_result jsonb; q jsonb; before_facts text;foreign_tour uuid;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_e08_arrival383_%' THEN RAISE EXCEPTION 'isolated_arrival_test_only'; END IF;
 IF has_table_privilege('authenticated','floor_private.entry_arrivals_v1','SELECT,INSERT,UPDATE,DELETE')
  OR has_function_privilege('anon','public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text)','EXECUTE')
  OR has_function_privilege('service_role','public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text)','EXECUTE')
  OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='floor_private.entry_arrivals_v1'::regclass)
 THEN RAISE EXCEPTION 'arrival_acl_or_rls'; END IF;
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_registrations t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.dealer_pt_wage_payments t)
 )::text) INTO before_facts;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 SELECT id INTO STRICT foreign_tour FROM public.tournaments t WHERE club_id<>(f->>'club')::uuid
  AND NOT floor_private.can_confirm_entry_arrival_v1(actor,club_id) LIMIT 1;
 result:=public.resolve_floor_entry_arrival_v1(actor,gen_random_uuid(),p||jsonb_build_object('tournament_id',foreign_tour),'confirm');
 IF result->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'foreign_club_writer_disclosed'; END IF;
 result:=public.get_floor_entry_arrival_v1(foreign_tour,(p->>'entry_id')::uuid);
 IF result->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'foreign_club_reader_disclosed'; END IF;
 result:=public.get_floor_entry_arrival_v1((f->>'tour')::uuid,(p->>'entry_id')::uuid);
 IF result->>'status'<>'not_found' THEN RAISE EXCEPTION 'auto_seat_is_not_arrival: %',result; END IF;
 IF EXISTS(SELECT 1 FROM public.tournament_hands WHERE tournament_id=(f->>'tour')::uuid) THEN RAISE EXCEPTION 'before_hand_fixture_required'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,p,'confirm');
 IF result->>'status'<>'confirmed' OR result->'attendance'->>'entry_id'<>p->>'entry_id'
  OR result->'attendance'->>'confirmed_by'<>actor::text OR result->>'request_id'<>request::text
  OR result->'intent' IS DISTINCT FROM p THEN RAISE EXCEPTION 'exact_confirmation: %',result; END IF;
 first_result:=result;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,p,'confirm');
 IF result IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'same_uuid_replay_changed'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,p,'read');
 IF result IS DISTINCT FROM first_result THEN RAISE EXCEPTION 'lost_ack_receipt_changed'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,p||jsonb_build_object('seat_number',9),'confirm');
 IF p->>'seat_number'='9' THEN
  result:=public.resolve_floor_entry_arrival_v1(actor,request,p||jsonb_build_object('seat_number',8),'confirm');
 END IF;
 IF result->>'error'<>'IDEMPOTENCY_CONFLICT' THEN RAISE EXCEPTION 'intent_conflict_not_denied: %',result; END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'peer',true);
 result:=public.resolve_floor_entry_arrival_v1((f->>'peer')::uuid,gen_random_uuid(),p,'confirm');
 IF result->>'status'<>'confirmed' OR result->'attendance' IS DISTINCT FROM first_result->'attendance'
  OR result->'already_confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'two_floor_not_one_event: %',result; END IF;
 IF (SELECT count(*) FROM floor_private.entry_arrivals_v1 WHERE entry_id=(p->>'entry_id')::uuid)<>1 THEN RAISE EXCEPTION 'duplicate_arrival'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,p,'read');
 IF result->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'foreign_actor_receipt_disclosed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'cashier',true);
 result:=public.resolve_floor_entry_arrival_v1((f->>'cashier')::uuid,gen_random_uuid(),p,'confirm');
 IF result->>'error'<>'actor_not_allowed' THEN RAISE EXCEPTION 'cashier_confirmed_arrival'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 q:=f->'otherPayload'; request:=gen_random_uuid();
 result:=public.resolve_floor_entry_arrival_v1(actor,request,q,'read');
 IF result->>'status'<>'not_found' THEN RAISE EXCEPTION 'unwritten_intent_read'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,q,'cancel');
 IF result->>'status'<>'cancelled' THEN RAISE EXCEPTION 'cancel_missing_intent'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,request,q,'confirm');
 IF result->>'status'<>'cancelled' THEN RAISE EXCEPTION 'late_writer_escaped_tombstone'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,gen_random_uuid(),q||jsonb_build_object('table_session_id',gen_random_uuid()),'confirm');
 IF result->>'status'<>'rejected' THEN RAISE EXCEPTION 'old_session_accepted: %',result; END IF;
 IF EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 WHERE entry_id=(q->>'entry_id')::uuid) THEN RAISE EXCEPTION 'stale_request_wrote_arrival'; END IF;
 result:=public.resolve_floor_entry_arrival_v1(actor,gen_random_uuid(),q,'confirm');
 IF result->>'status'<>'confirmed' OR result->'attendance'->>'seat_id'<>q->>'seat_id'
  OR result->'attendance'->>'table_session_id'<>q->>'table_session_id' THEN RAISE EXCEPTION 'canonical_moved_entry_rejected: %',result; END IF;
 BEGIN
  DELETE FROM floor_private.entry_arrivals_v1 WHERE entry_id=(p->>'entry_id')::uuid;
  RAISE EXCEPTION 'mutable_arrival';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
 IF before_facts IS DISTINCT FROM (SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_registrations t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.dealer_pt_wage_payments t)
 )::text)) THEN RAISE EXCEPTION 'financial_or_seating_facts_changed'; END IF;
 RAISE NOTICE 'PASS arrival: auto-seat excluded; exact before-hand proof; same UUID; lost ACK; conflict; two Floor; foreign actor; Cashier denied; cancel tombstone; stale session; immutable; source facts conserved';
END $test$;
ROLLBACK;
