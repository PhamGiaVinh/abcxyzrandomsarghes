-- Run after the readiness/official-results test, inside its outer rollback.
SELECT md5(jsonb_build_array(
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_entries r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY actor_id,request_id) FROM floor_private.tournament_results_receipts424 r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY tournament_id,source_hash) FROM floor_private.tournament_ranking_reviews296 r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_prize_payments r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_close_report r))::text) AS results425_before_revoke
\gset
SELECT set_config('test.results425.before_revoke',:'results425_before_revoke',true);
-- RESULTS425_REVERSE
DO $$ BEGIN
 ASSERT md5(replace(pg_get_functiondef('floor_private.felt_tournament_close_blockers_v1(uuid)'::regprocedure),chr(13),''))='b666915de24b56fc23d3369cccb3fddb';
 ASSERT current_setting('test.results425.before_revoke')=md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_entries r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY actor_id,request_id) FROM floor_private.tournament_results_receipts424 r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY tournament_id,source_hash) FROM floor_private.tournament_ranking_reviews296 r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_prize_payments r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_close_report r))::text),'results425_revoke_changed_history';
END $$;
SELECT 'RESULTS425_REVERSE_RESTORES_EXACT_READINESS_AND_PRESERVES_HISTORY_PASS';
