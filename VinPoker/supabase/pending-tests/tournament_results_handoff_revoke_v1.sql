-- Appended after handoff tests, inside the same owned outer rollback.
SELECT md5(jsonb_build_array(
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_entries r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY actor_id,request_id) FROM floor_private.tournament_results_receipts424 r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY tournament_id,source_hash) FROM floor_private.tournament_ranking_reviews296 r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_prize_payments r),
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_close_report r))::text) AS results424_before_revoke
\gset
SELECT set_config('test.results424.before_revoke',:'results424_before_revoke',true);
-- RESULTS424_FORWARD_REVOKE
DO $$ BEGIN
 ASSERT current_setting('test.results424.before_revoke')=md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_entries r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY actor_id,request_id) FROM floor_private.tournament_results_receipts424 r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY tournament_id,source_hash) FROM floor_private.tournament_ranking_reviews296 r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_prize_payments r),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_close_report r))::text),'forward_revoke_changed_business_history';
 BEGIN
  PERFORM set_config('role','authenticated',true);
  PERFORM public.finalize_tournament_results_v1(current_setting('test.results424.cashier_intent')::jsonb);
  RAISE EXCEPTION 'test_disabled_writer_callable';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN
  PERFORM set_config('role','authenticated',true);
  PERFORM public.get_tournament_results_finalization_receipt_v1(current_setting('test.results424.cashier_intent')::jsonb);
  RAISE EXCEPTION 'test_disabled_reader_callable';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 ASSERT current_user='postgres';
END $$;
SELECT 'RESULTS424_FORWARD_REVOKE_PRESERVES_OFFICIAL_RANKS_REVIEWS_RECEIPTS_AND_MONEY_PASS';
