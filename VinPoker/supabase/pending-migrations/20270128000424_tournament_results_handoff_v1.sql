-- LOCAL CANDIDATE. Explicit official-results handoff before prize payment.
-- Review296 remains approval-only; finalizer182 remains server-only.
-- No historical places, payments, close reports or migration ledger are repaired.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('public.finalize_tournament_results(uuid)'::regprocedure),chr(13),''))<>'76f8ef3abc3aa2e5c506c5eb283dc90c'
 OR has_function_privilege('authenticated','public.finalize_tournament_results(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.finalize_tournament_results(uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.finalize_tournament_results(uuid)','EXECUTE')
 OR to_regprocedure('public.get_tournament_ranking_review_v1(uuid)') IS NULL
 OR to_regclass('floor_private.tournament_ranking_reviews296') IS NULL
 OR to_regclass('floor_private.tournament_results_receipts424') IS NOT NULL
 OR to_regprocedure('public.finalize_tournament_results_v1(jsonb)') IS NOT NULL
 OR to_regprocedure('public.get_tournament_results_finalization_receipt_v1(jsonb)') IS NOT NULL
 OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20270128000424')
 THEN RAISE EXCEPTION 'results424_dependency_or_catalog_drift';END IF;
END $$;

CREATE TABLE floor_private.tournament_results_receipts424(
 actor_id uuid NOT NULL,request_id uuid NOT NULL,
 tournament_id uuid NOT NULL UNIQUE REFERENCES public.tournaments(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 source_hash text NOT NULL CHECK(source_hash~'^[a-f0-9]{32}$'),
 review_request_id uuid,payload jsonb NOT NULL,result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE floor_private.tournament_results_receipts424 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.tournament_results_receipts424 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.tournament_results_receipt_immutable424() RETURNS trigger
 LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'official_results_receipt_immutable';END $$;
REVOKE ALL ON FUNCTION floor_private.tournament_results_receipt_immutable424() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tournament_results_receipt_immutable424 BEFORE UPDATE OR DELETE
 ON floor_private.tournament_results_receipts424 FOR EACH ROW
 EXECUTE FUNCTION floor_private.tournament_results_receipt_immutable424();

CREATE FUNCTION public.finalize_tournament_results_v1(p_intent jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE actor uuid:=auth.uid();v_request_id uuid;tour uuid;v_source_hash text;club uuid;
 v jsonb;source jsonb;r floor_private.tournament_results_receipts424%ROWTYPE;
 result jsonb;finalized jsonb;ordered_ids jsonb;review_id uuid;
BEGIN
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_results_intent';END IF;
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated'
 OR actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid
 THEN RAISE EXCEPTION 'official_results_actor_not_allowed' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_intent) k WHERE k NOT IN('actor_id','request_id','tournament_id','expected_source_hash'))
 THEN RAISE EXCEPTION 'invalid_results_intent';END IF;
 v_request_id:=(p_intent->>'request_id')::uuid;tour:=(p_intent->>'tournament_id')::uuid;
 v_source_hash:=p_intent->>'expected_source_hash';
 IF v_request_id IS NULL OR tour IS NULL OR v_source_hash IS NULL OR v_source_hash!~'^[a-f0-9]{32}$'
 THEN RAISE EXCEPTION 'invalid_results_intent';END IF;
 -- Existing canonical reader enforces the current club policy, including on retry.
 v:=public.get_tournament_ranking_review_v1(tour);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('results424:'||actor::text||':'||v_request_id::text,0));
 SELECT club_id INTO STRICT club FROM public.tournaments WHERE id=tour FOR UPDATE;
 v:=public.get_tournament_ranking_review_v1(tour);
 SELECT * INTO r FROM floor_private.tournament_results_receipts424 x WHERE x.actor_id=actor AND x.request_id=v_request_id;
 IF FOUND THEN
  IF r.payload IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';END IF;
  RETURN r.result;
 END IF;
 -- Freeze hand evidence before participation rows, under the tournament lock.
 PERFORM 1 FROM public.tournament_hands WHERE tournament_id=tour ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.tournament_entries WHERE tournament_id=tour ORDER BY id FOR UPDATE;
 v:=public.get_tournament_ranking_review_v1(tour);source:=v->'source';
 IF source->>'hasOfficial'='true'
 OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=tour)
 OR EXISTS(SELECT 1 FROM public.tournament_prize_payments WHERE tournament_id=tour)
 THEN RAISE EXCEPTION 'official_results_immutable';END IF;
 IF source->>'sourceHash' IS DISTINCT FROM v_source_hash THEN RAISE EXCEPTION 'official_results_source_changed';END IF;
 IF (source->>'survivors')::integer<>1 OR (source->>'field')::integer<2
 OR (source->>'missingOrders')::integer<>0 OR (source->>'activeHand')::boolean OR (source->>'evidencePending')::boolean
 THEN RAISE EXCEPTION 'official_results_not_ready';END IF;
 IF (source->>'requiresReview')::boolean AND v->'review'='null'::jsonb
 THEN RAISE EXCEPTION 'official_results_review_required';END IF;
 review_id:=(v->'review'->>'request_id')::uuid;
 finalized:=public.finalize_tournament_results(tour);
 IF finalized->>'ok' IS DISTINCT FROM 'true'
 OR floor_private.felt_official_results_close_status_v1(tour)->>'status' IS DISTINCT FROM 'preserved'
 THEN RAISE EXCEPTION 'official_results_finalization_failed';END IF;
 SELECT jsonb_agg(id ORDER BY finished_place) INTO ordered_ids FROM public.tournament_entries
 WHERE tournament_id=tour AND finished_place IS NOT NULL;
 result:=jsonb_build_object('ok',true,'status','finalized','tournament_id',tour,'club_id',club,
  'actor_id',actor,'request_id',v_request_id,'source_hash',v_source_hash,'review_request_id',review_id,
  'ordered_entry_ids',ordered_ids);
 INSERT INTO floor_private.tournament_results_receipts424(actor_id,request_id,tournament_id,club_id,source_hash,review_request_id,payload,result)
 VALUES(actor,v_request_id,tour,club,v_source_hash,review_id,p_intent,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.finalize_tournament_results_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.finalize_tournament_results_v1(jsonb) TO authenticated;

CREATE FUNCTION public.get_tournament_results_finalization_receipt_v1(p_intent jsonb) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();v_request_id uuid;tour uuid;r floor_private.tournament_results_receipts424%ROWTYPE;
BEGIN
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_results_intent';END IF;
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated'
 OR actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid
 THEN RAISE EXCEPTION 'official_results_actor_not_allowed' USING ERRCODE='42501';END IF;
 v_request_id:=(p_intent->>'request_id')::uuid;tour:=(p_intent->>'tournament_id')::uuid;
 IF v_request_id IS NULL OR tour IS NULL THEN RAISE EXCEPTION 'invalid_results_intent';END IF;
 PERFORM public.get_tournament_ranking_review_v1(tour);
 SELECT * INTO r FROM floor_private.tournament_results_receipts424 x WHERE x.actor_id=actor AND x.request_id=v_request_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'outcome','not_found','result',NULL);END IF;
 IF r.payload IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';END IF;
 RETURN jsonb_build_object('ok',true,'outcome','recorded','result',r.result);
END $$;
REVOKE ALL ON FUNCTION public.get_tournament_results_finalization_receipt_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_tournament_results_finalization_receipt_v1(jsonb) TO authenticated;
DO $$ DECLARE item record;p pg_proc%ROWTYPE;BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.finalize_tournament_results_v1(jsonb)','v',ARRAY['search_path=""','lock_timeout=250ms']::text[]),
  ('public.get_tournament_results_finalization_receipt_v1(jsonb)','s',ARRAY['search_path=""']::text[])
 )v(signature,volatility,config) LOOP
  SELECT * INTO STRICT p FROM pg_proc WHERE oid=item.signature::regprocedure;
  IF p.proowner<>'postgres'::regrole OR NOT p.prosecdef OR p.provolatile::text<>item.volatility
  OR p.proconfig IS DISTINCT FROM item.config OR p.prorettype<>'jsonb'::regtype OR p.proretset
  OR p.pronargdefaults<>0 OR p.proargtypes::text<>'3802'
  OR (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
   FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a WHERE a.privilege_type='EXECUTE')
   IS DISTINCT FROM ARRAY['authenticated','postgres']::text[]
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE a.grantee=0 OR a.is_grantable OR a.grantor<>p.proowner)
  THEN RAISE EXCEPTION 'results424_api_metadata_drift';END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='floor_private.tournament_results_receipts424'::regclass
  AND relowner='postgres'::regrole AND relrowsecurity)
 OR EXISTS(SELECT 1 FROM information_schema.role_table_grants WHERE table_schema='floor_private'
  AND table_name='tournament_results_receipts424' AND grantee IN('PUBLIC','anon','authenticated','service_role'))
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='floor_private.tournament_results_receipts424'::regclass
  AND tgname='tournament_results_receipt_immutable424' AND NOT tgisinternal AND tgenabled='O'
  AND tgfoid='floor_private.tournament_results_receipt_immutable424()'::regprocedure)
 OR has_function_privilege('authenticated','public.finalize_tournament_results(uuid)','EXECUTE')
 OR has_function_privilege('anon','public.finalize_tournament_results(uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.finalize_tournament_results(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'results424_private_receipt_or_bare_finalizer_drift';END IF;
END $$;
-- Recovery is a separately guarded forward revoke of the two new APIs.
-- Preserve official ranks and immutable receipts; never undo participant results.
COMMIT;
