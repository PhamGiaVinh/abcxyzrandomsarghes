-- REVIEWED SCOPE REQUIRED before production use. Forward disable only.
-- Revoke these new APIs; preserve official ranks, reviews, receipts and money.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('public.finalize_tournament_results_v1(jsonb)'::regprocedure),chr(13),''))<>'2ee954e28fd893f0595c997e5cd82041'
 OR md5(replace(pg_get_functiondef('public.get_tournament_results_finalization_receipt_v1(jsonb)'::regprocedure),chr(13),''))<>'179ba359125f4e22ae6ef42ae633ce7e'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='floor_private.tournament_results_receipts424'::regclass
  AND relowner='postgres'::regrole AND relrowsecurity)
 THEN RAISE EXCEPTION 'results424_revoke_catalog_drift';END IF;
END $$;
REVOKE ALL ON FUNCTION public.finalize_tournament_results_v1(jsonb),
 public.get_tournament_results_finalization_receipt_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.finalize_tournament_results_v1(jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.finalize_tournament_results_v1(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.finalize_tournament_results_v1(jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.get_tournament_results_finalization_receipt_v1(jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.get_tournament_results_finalization_receipt_v1(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.get_tournament_results_finalization_receipt_v1(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'results424_revoke_failed';END IF;
END $$;
COMMIT;
