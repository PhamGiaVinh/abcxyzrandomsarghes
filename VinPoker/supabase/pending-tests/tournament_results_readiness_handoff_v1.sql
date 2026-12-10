-- Extend ranking857; approval alone must leave an explicit official-results step.
UPDATE public.tournament_hands SET status='completed' WHERE id='fa857000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
DO $$ DECLARE v jsonb;r jsonb;intent jsonb;BEGIN
 r:=public.get_tournament_close_readiness_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT r->'blockers' ? 'manual_ranking_review_required';
 v:=public.get_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002');
 r:=public.confirm_tournament_ranking_review_v1('fa857000-0000-4000-8000-000000000002',v->'source'->>'sourceHash',
  ARRAY['fa857000-0000-4000-8000-000000000023','fa857000-0000-4000-8000-000000000022',
   'fa857000-0000-4000-8000-000000000021','fa857000-0000-4000-8000-000000000024']::uuid[],
  'ac885000-0000-4000-8000-000000000001',auth.uid());ASSERT r->>'outcome'='recorded';
 r:=public.get_tournament_close_readiness_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT r->'blockers' ? 'official_results_finalization_required','missing_explicit_results_handoff';
 ASSERT r->>'ready'='false';
 BEGIN
  PERFORM public.close_tournament('fa857000-0000-4000-8000-000000000002','TEST must finalize first');
  RAISE EXCEPTION 'test_close_bypassed_explicit_results';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'floor_tournament_close_blocked' THEN RAISE;END IF;END;
 intent:=jsonb_build_object('actor_id',auth.uid(),'request_id','ac885000-0000-4000-8000-000000000002',
  'tournament_id','fa857000-0000-4000-8000-000000000002','expected_source_hash',v->'source'->>'sourceHash');
 r:=public.finalize_tournament_results_v1(intent);ASSERT r->>'status'='finalized';
 r:=public.get_tournament_close_readiness_v1('fa857000-0000-4000-8000-000000000002');
 ASSERT NOT(r->'blockers' ? 'official_results_finalization_required') AND r->>'ready'='true',r::text;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_close_report);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_prize_payments);
END $$;
SELECT 'RESULTS425_READINESS_REQUIRED_UNTIL_AUDITED_FINALIZATION_PASS';
