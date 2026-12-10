\set ON_ERROR_STOP on
-- Native authorization/ranking contract only. Synthetic claims and participants;
-- genuine Auth, paid hands and receiving UI require the separate browser journey.
BEGIN;
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 ASSERT inet_server_port()=5659 AND host(inet_server_addr())='127.0.0.1';
 ASSERT current_setting('data_directory')='/tmp/vinpoker-full-journey-c0c27d1e-20261211/data';
 IF current_database()='postgres' THEN
  ASSERT (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database())=
   'vinpoker-owned-native-full-journey-c0c27d1e-20261211';
 ELSE
  ASSERT current_database()='vinpoker_results_floor_concurrency_20261211';
  ASSERT (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database())=
   'vinpoker-owned-results-floor-concurrency-20261211-source-c0c27d1e';
 END IF;
 ASSERT to_regclass('ops_load_fixture_v1.schema_fence') IS NULL;
 ASSERT NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname IN('pg_net','pg_cron'));
 ASSERT NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='fa857000-0000-4000-8000-000000000001');
END $$;
INSERT INTO auth.users(id) SELECT ('fa857000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(10,17)n;
INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000010','Explicit Floor ranking TEST','TEST','approved'),
 ('fa857000-0000-4000-8000-000000000004','fa857000-0000-4000-8000-000000000017','Foreign Floor TEST','TEST','approved');
INSERT INTO public.club_settings(club_id,player_history_enabled,auto_swing_enabled) VALUES
 ('fa857000-0000-4000-8000-000000000001',true,false);
INSERT INTO public.club_floors(club_id,user_id,granted_by) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000015','fa857000-0000-4000-8000-000000000010'),
 ('fa857000-0000-4000-8000-000000000004','fa857000-0000-4000-8000-000000000016','fa857000-0000-4000-8000-000000000017');
INSERT INTO public.club_trackers(club_id,user_id,granted_by) VALUES
 ('fa857000-0000-4000-8000-000000000001','fa857000-0000-4000-8000-000000000014','fa857000-0000-4000-8000-000000000010');
INSERT INTO public.tournaments(id,club_id,name,status,live_status) VALUES
 ('fa857000-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000001','Explicit Floor ranking TEST','active','playing');
INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,current_stack,status,source)
 SELECT ('fa857000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fa857000-0000-4000-8000-000000000002',
 ('fa857000-0000-4000-8000-'||lpad((n-10)::text,12,'0'))::uuid,1,20000,'registered','manual' FROM generate_series(21,23)n;
UPDATE public.tournaments SET registration_closed_at=now() WHERE id='fa857000-0000-4000-8000-000000000002';
INSERT INTO public.tournament_hands(id,tournament_id,hand_number,status,created_by) VALUES
 ('fa857000-0000-4000-8000-000000000003','fa857000-0000-4000-8000-000000000002',1,'completed','fa857000-0000-4000-8000-000000000010');
INSERT INTO public.hand_players(hand_id,tournament_id,player_id,entry_number,seat_number,starting_stack,ending_stack,is_eliminated)
 SELECT 'fa857000-0000-4000-8000-000000000003','fa857000-0000-4000-8000-000000000002',
 ('fa857000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,1,n-10,20000,CASE WHEN n=13 THEN 60000 ELSE 0 END,n<>13 FROM generate_series(11,13)n;
SELECT set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000015',true);
SELECT set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000015","role":"authenticated"}',true);
UPDATE public.tournament_entries SET status='busted',current_stack=0,busted_at=now() WHERE id='fa857000-0000-4000-8000-000000000021';
INSERT INTO public.tournament_eliminations(tournament_id,player_id,entry_number,hand_id,position,prize) VALUES
 ('fa857000-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000011',1,'fa857000-0000-4000-8000-000000000003',0,0);
UPDATE public.tournament_entries SET status='busted',current_stack=0,busted_at=now() WHERE id='fa857000-0000-4000-8000-000000000022';
INSERT INTO public.tournament_eliminations(tournament_id,player_id,entry_number,hand_id,position,prize) VALUES
 ('fa857000-0000-4000-8000-000000000002','fa857000-0000-4000-8000-000000000012',1,'fa857000-0000-4000-8000-000000000003',0,0);
\if :{?results_floor_fixture_only}
-- Committing this synthetic setup is allowed only in the separate, one-shot
-- concurrency clone. The normal contract test always rolls back its fixture.
DO $$ BEGIN ASSERT current_database()='vinpoker_results_floor_concurrency_20261211';END $$;
COMMIT;
SELECT 'EXPLICIT_FLOOR_CONCURRENCY_FIXTURE_ONLY_NOT_A_TEST_PASS';
\quit
\endif
SET LOCAL ROLE authenticated;
DO $$ DECLARE tour uuid:='fa857000-0000-4000-8000-000000000002';v jsonb;intent jsonb;r jsonb;denied uuid;
 ids uuid[]:=ARRAY['fa857000-0000-4000-8000-000000000023','fa857000-0000-4000-8000-000000000021','fa857000-0000-4000-8000-000000000022']::uuid[];
BEGIN
 v:=public.get_tournament_ranking_review_v1(tour);
 ASSERT v->'source'->>'requiresReview'='true' AND v->'source'->>'hasOfficial'='false';
 intent:=jsonb_build_object('actor_id',auth.uid(),'request_id','fa857000-0000-4000-8000-000000000041','tournament_id',tour,'expected_source_hash',v->'source'->>'sourceHash');
 PERFORM set_config('test.explicit_floor.intent',intent::text,true);
 BEGIN PERFORM public.finalize_tournament_results_v1(intent);RAISE EXCEPTION 'missing_review_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'official_results_review_required' THEN RAISE;END IF;END;
 PERFORM public.confirm_tournament_ranking_review_v1(tour,v->'source'->>'sourceHash',ids,'fa857000-0000-4000-8000-000000000040',auth.uid());
 FOREACH denied IN ARRAY ARRAY['fa857000-0000-4000-8000-000000000014','fa857000-0000-4000-8000-000000000016','fa857000-0000-4000-8000-000000000011']::uuid[] LOOP
  PERFORM set_config('request.jwt.claim.sub',denied::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',denied,'role','authenticated')::text,true);
  BEGIN PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('actor_id',denied));RAISE EXCEPTION 'unrelated_actor_accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000015',true);
 PERFORM set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000015","role":"authenticated"}',true);
 BEGIN PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('actor_id','fa857000-0000-4000-8000-000000000010'));RAISE EXCEPTION 'spoofed_actor_accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('expected_source_hash',repeat('0',32)));RAISE EXCEPTION 'stale_source_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'official_results_source_changed' THEN RAISE;END IF;END;
 -- The preexisting Owner branch still uses the original finalizer; subtransaction rollback keeps the Floor case fresh.
 BEGIN
  PERFORM set_config('request.jwt.claim.sub','fa857000-0000-4000-8000-000000000010',true);
  PERFORM set_config('request.jwt.claims','{"sub":"fa857000-0000-4000-8000-000000000010","role":"authenticated"}',true);
  r:=public.finalize_tournament_results_v1(intent||jsonb_build_object('actor_id',auth.uid(),'request_id','fa857000-0000-4000-8000-000000000042'));
  ASSERT r->>'actor_id'=auth.uid()::text AND r->'ordered_entry_ids'=to_jsonb(ids);
  RAISE EXCEPTION 'owner_probe_rollback';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'owner_probe_rollback' THEN RAISE;END IF;END;
 r:=public.finalize_tournament_results_v1(intent);
 ASSERT r->>'status'='finalized' AND r->'ordered_entry_ids'=to_jsonb(ids),r::text;
 ASSERT public.finalize_tournament_results_v1(intent)=r;
 ASSERT public.get_tournament_results_finalization_receipt_v1(intent)=jsonb_build_object('ok',true,'outcome','recorded','result',r);
 BEGIN PERFORM public.finalize_tournament_results_v1(intent||jsonb_build_object('expected_source_hash',repeat('1',32)));RAISE EXCEPTION 'changed_retry_accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'IDEMPOTENCY_CONFLICT' THEN RAISE;END IF;END;
 BEGIN PERFORM floor_private.finalize_tournament_results_floor_v1(tour);RAISE EXCEPTION 'private_helper_exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.finalize_tournament_results(tour);RAISE EXCEPTION 'bare_finalizer_exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
-- All preexisting implicit callers still use the unchanged legacy role gate.
DO $$ BEGIN
 ASSERT public.finalize_tournament_results('fa857000-0000-4000-8000-000000000002')->>'error'='actor_not_allowed';
 ASSERT md5(replace(pg_get_functiondef('public.finalize_tournament_results(uuid)'::regprocedure),chr(13),''))='76f8ef3abc3aa2e5c506c5eb283dc90c';
 ASSERT NOT has_function_privilege('anon','floor_private.finalize_tournament_results_floor_v1(uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','floor_private.finalize_tournament_results_floor_v1(uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('service_role','floor_private.finalize_tournament_results_floor_v1(uuid)','EXECUTE');
 ASSERT (SELECT count(*)=1 FROM floor_private.tournament_results_receipts424);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_prize_payments);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_close_report);
END $$;
SAVEPOINT floor_revoked;
DELETE FROM public.club_floors WHERE user_id='fa857000-0000-4000-8000-000000000015';
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.finalize_tournament_results_v1(current_setting('test.explicit_floor.intent')::jsonb);
 RAISE EXCEPTION 'revoked_floor_replay_accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.get_tournament_results_finalization_receipt_v1(jsonb_build_object('actor_id',auth.uid(),'request_id','fa857000-0000-4000-8000-000000000041','tournament_id','fa857000-0000-4000-8000-000000000002'));
 RAISE EXCEPTION 'revoked_floor_receipt_accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
ROLLBACK TO floor_revoked;
-- A normal last bust by Floor still cannot automatically finalize. The explicit
-- intent can then finalize the same sequential result without a review group.
INSERT INTO public.tournaments(id,club_id,name,status,live_status) VALUES
 ('fa857000-0000-4000-8000-000000000005','fa857000-0000-4000-8000-000000000001','Sequential Floor TEST','active','playing');
INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,current_stack,status,source) VALUES
 ('fa857000-0000-4000-8000-000000000051','fa857000-0000-4000-8000-000000000005','fa857000-0000-4000-8000-000000000011',1,20000,'registered','manual'),
 ('fa857000-0000-4000-8000-000000000052','fa857000-0000-4000-8000-000000000005','fa857000-0000-4000-8000-000000000012',1,20000,'registered','manual');
UPDATE public.tournaments SET registration_closed_at=now() WHERE id='fa857000-0000-4000-8000-000000000005';
UPDATE public.tournament_entries SET status='busted',current_stack=0,busted_at=now() WHERE id='fa857000-0000-4000-8000-000000000051';
DO $$ BEGIN ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_entries WHERE tournament_id='fa857000-0000-4000-8000-000000000005' AND finished_place IS NOT NULL),'implicit_floor_finalization_activated';END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE tour uuid:='fa857000-0000-4000-8000-000000000005';v jsonb;r jsonb;BEGIN
 v:=public.get_tournament_ranking_review_v1(tour);
 ASSERT v->'source'->>'requiresReview'='false' AND v->'source'->>'hasOfficial'='false';
 r:=public.finalize_tournament_results_v1(jsonb_build_object('actor_id',auth.uid(),'request_id','fa857000-0000-4000-8000-000000000053',
  'tournament_id',tour,'expected_source_hash',v->'source'->>'sourceHash'));
 ASSERT r->>'status'='finalized' AND r->'review_request_id'='null'::jsonb;
 ASSERT r->'ordered_entry_ids'='["fa857000-0000-4000-8000-000000000052","fa857000-0000-4000-8000-000000000051"]'::jsonb;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'EXPLICIT_FLOOR_RESULTS_NATIVE_CONTRACT_PASS_NOT_AUTH_OR_PAID_UI_ACCEPTANCE';
