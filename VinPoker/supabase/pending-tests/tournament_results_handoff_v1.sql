-- Extension of ranking857's unchanged synthetic state, under its outer rollback.
-- Run after canonical123/180/181/182/296. No direct finalizer workaround.
UPDATE public.tournament_hands SET status='completed'
 WHERE id='fa857000-0000-4000-8000-000000000003';
INSERT INTO public.club_trackers(club_id,user_id,granted_by) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000011','fa857000-0000-4000-8000-000000000010');
INSERT INTO public.club_floors(club_id,user_id,granted_by) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000012','fa857000-0000-4000-8000-000000000010');
INSERT INTO public.clubs(id,owner_id,name,region) VALUES
 ('ac884100-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000014','Results424 foreign TEST','TEST');
INSERT INTO public.tournaments(id,club_id,name,status,live_status) VALUES
 ('ac884200-0000-4000-8000-000000000001','ac884100-0000-4000-8000-000000000001','Results424 foreign TEST','active','playing');
SAVEPOINT results424_active_hand;
UPDATE public.tournament_hands SET status='in_progress' WHERE id='fa857000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
DO $$ DECLARE v jsonb; intent jsonb;BEGIN
 v:=public.get_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT v->'source'->>'activeHand'='true';
 intent:=jsonb_build_object('actor_id',auth.uid(),'request_id','ac884000-0000-4000-8000-000000000011',
  'tournament_id','fa857000-0000-4000-8000-000000000002','expected_source_hash',v->'source'->>'sourceHash');
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent);RAISE EXCEPTION 'test_active_hand_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'official_results_not_ready' THEN RAISE;END IF;END;
 ASSERT public.get_tournament_results_finalization_receipt_v1(intent)->>'outcome'='not_found';
END $$;
RESET ROLE;
ROLLBACK TO results424_active_hand;
SET LOCAL ROLE authenticated;
DO $$ DECLARE v jsonb; intent jsonb; r jsonb; replay jsonb; ids uuid[]; denied_actor uuid; BEGIN
 v:=public.get_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT v->'source'->>'requiresReview'='true' AND v->'source'->>'hasOfficial'='false';
 intent:=jsonb_build_object('actor_id',auth.uid(),'request_id','ac884000-0000-4000-8000-000000000001',
  'tournament_id','fa857000-0000-4000-8000-000000000002','expected_source_hash',v->'source'->>'sourceHash');
 r:=public.get_tournament_results_finalization_receipt_v1(intent);
 ASSERT r=jsonb_build_object('ok',true,'outcome','not_found','result',NULL);
 FOREACH denied_actor IN ARRAY ARRAY['fa857000-0000-4000-8000-000000000011','fa857000-0000-4000-8000-000000000012',
  'fa857000-0000-4000-8000-000000000014']::uuid[] LOOP
  PERFORM set_config('request.jwt.claim.sub',denied_actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',denied_actor,'role','authenticated')::text,true);
  BEGIN
   PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('actor_id',denied_actor));
   RAISE EXCEPTION 'test_dedicated_or_foreign_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  BEGIN
   PERFORM public.get_tournament_results_finalization_receipt_v1(intent||jsonb_build_object('actor_id',denied_actor));
   RAISE EXCEPTION 'test_foreign_receipt_reader_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000010',true);
 PERFORM set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000010","role":"authenticated"}',true);
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('tournament_id','ac884200-0000-4000-8000-000000000001'));
  RAISE EXCEPTION 'test_cross_club_tournament_accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 ASSERT public.get_tournament_results_finalization_receipt_v1(intent)->>'outcome'='not_found';
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent);
  RAISE EXCEPTION 'test_missing_review_accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'official_results_review_required' THEN RAISE;END IF;
 END;
 ids:=ARRAY['fa857000-0000-4000-8000-000000000023','fa857000-0000-4000-8000-000000000022',
  'fa857000-0000-4000-8000-000000000021','fa857000-0000-4000-8000-000000000024']::uuid[];
 r:=public.confirm_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002',
  v->'source'->>'sourceHash',ids,'ac884000-0000-4000-8000-000000000002',auth.uid());
 ASSERT r->>'outcome'='recorded';
 v:=public.get_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT v->'source'->>'hasOfficial'='false','confirmation_must_remain_separate';
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('expected_source_hash',repeat('0',32)));
  RAISE EXCEPTION 'test_stale_source_accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'official_results_source_changed' THEN RAISE;END IF;
 END;
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('actor_id','fa857000-0000-4000-8000-000000000011'));
  RAISE EXCEPTION 'test_actor_spoof_accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 r:=public.finalize_tournament_results_v1(intent);
 ASSERT r->>'ok'='true' AND r->>'status'='finalized';
 ASSERT r->'ordered_entry_ids'=to_jsonb(ids) AND r->>'review_request_id'='ac884000-0000-4000-8000-000000000002',r::text;
 replay:=public.finalize_tournament_results_v1(intent);ASSERT replay=r,'exact_write_replay_changed';
 replay:=public.get_tournament_results_finalization_receipt_v1(intent);
 ASSERT replay=jsonb_build_object('ok',true,'outcome','recorded','result',r),'read_receipt_changed';
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('expected_source_hash',repeat('1',32)));
  RAISE EXCEPTION 'test_idempotency_conflict_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'IDEMPOTENCY_CONFLICT' THEN RAISE;END IF;END;
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('request_id','ac884000-0000-4000-8000-000000000003'));
  RAISE EXCEPTION 'test_official_rewrite_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'official_results_immutable' THEN RAISE;END IF;END;
 BEGIN
  PERFORM public.finalize_tournament_results('fa857000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'test_bare_finalizer_exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT jsonb_object_agg(right(player_id::text,2),finished_place)='{"11":3,"12":2,"13":1,"14":4}'::jsonb
  FROM public.tournament_entries WHERE tournament_id='fa857000-0000-4000-8000-000000000002');
 ASSERT (SELECT count(*)=1 FROM floor_private.tournament_results_receipts424);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_prize_payments);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_close_report);
 ASSERT NOT has_table_privilege('authenticated','floor_private.tournament_results_receipts424','SELECT');
 ASSERT NOT has_table_privilege('service_role','floor_private.tournament_results_receipts424','SELECT');
 BEGIN
  UPDATE floor_private.tournament_results_receipts424 SET result='{}';
  RAISE EXCEPTION 'test_receipt_mutable';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'official_results_receipt_immutable' THEN RAISE;END IF;END;
END $$;
-- A non-simultaneous finish uses the same explicit handoff, without a review.
INSERT INTO public.tournaments(id,club_id,name,status,live_status) VALUES
 ('ac884200-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000001','Results424 sequential TEST','active','playing');
INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,current_stack,status,source) VALUES
 ('ac884300-0000-4000-8000-000000000001','ac884200-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000011',1,20000,'registered','manual'),
 ('ac884300-0000-4000-8000-000000000002','ac884200-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000012',1,20000,'registered','manual');
UPDATE public.tournaments SET registration_closed_at=now() WHERE id='ac884200-0000-4000-8000-000000000002';
SELECT set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000011',true);
SELECT set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000011","role":"authenticated"}',true);
UPDATE public.tournament_entries SET status='busted',current_stack=0,busted_at=now()
 WHERE id='ac884300-0000-4000-8000-000000000001';
INSERT INTO public.club_cashiers(club_id,user_id,granted_by) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000014','fa857000-0000-4000-8000-000000000010');
SELECT set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000014',true);
SELECT set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000014","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE v jsonb; intent jsonb;r jsonb;BEGIN
 v:=public.get_tournament_ranking_review_v1('ac884200-0000-4000-8000-000000000002');
 ASSERT v->'source'->>'requiresReview'='false' AND v->'source'->>'hasOfficial'='false';
 intent:=jsonb_build_object('actor_id',auth.uid(),'request_id','ac884000-0000-4000-8000-000000000010',
  'tournament_id','ac884200-0000-4000-8000-000000000002','expected_source_hash',v->'source'->>'sourceHash');
 r:=public.finalize_tournament_results_v1(intent);
 ASSERT r->>'status'='finalized' AND r->'review_request_id'='null'::jsonb;
 ASSERT r->'ordered_entry_ids'='["ac884300-0000-4000-8000-000000000002","ac884300-0000-4000-8000-000000000001"]'::jsonb;
 PERFORM set_config('test.results424.cashier_intent',intent::text,true);
END $$;
RESET ROLE;
SAVEPOINT results424_revoke_cashier;
DELETE FROM public.club_cashiers WHERE club_id='fa857000-0000-4000-8000-000000000001' AND user_id='fa857000-0000-4000-8000-000000000014';
SET LOCAL ROLE authenticated;
DO $$ DECLARE intent jsonb:=current_setting('test.results424.cashier_intent')::jsonb;BEGIN
 BEGIN
  PERFORM public.finalize_tournament_results_v1(intent);RAISE EXCEPTION 'test_revoked_cashier_replay_accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM public.get_tournament_results_finalization_receipt_v1(intent);RAISE EXCEPTION 'test_revoked_cashier_read_accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
ROLLBACK TO results424_revoke_cashier;
DO $$ BEGIN ASSERT (SELECT count(*)=2 FROM floor_private.tournament_results_receipts424);END $$;
SELECT 'RESULTS424_CATALOG:'||jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,
 'definitionMd5',md5(replace(pg_get_functiondef(p.oid),chr(13),'')),'owner',pg_get_userbyid(p.proowner),
 'definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl::text) ORDER BY p.oid::regprocedure::text)::text
 FROM pg_proc p WHERE p.oid IN('public.finalize_tournament_results_v1(jsonb)'::regprocedure,
 'public.get_tournament_results_finalization_receipt_v1(jsonb)'::regprocedure,
 'floor_private.tournament_results_receipt_immutable424()'::regprocedure);
SELECT 'RESULTS424_REVIEW_THEN_OFFICIAL_RECEIPT_REPLAY_AND_NO_MONEY_WRITES_PASS';
