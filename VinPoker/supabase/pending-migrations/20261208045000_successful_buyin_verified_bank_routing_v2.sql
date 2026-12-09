-- CLI scaffold 20261207165157. WIP, NO production approval.
-- Verified ingestion worker only. Preserve AUTO_CONFIRM and the original V04 gates.
-- Rollback: stop the new worker route, leave VINQ unmatched, retain all money facts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public.cashier_route_verified_intent_bank_v2(uuid,boolean)') IS NOT NULL
 OR to_regprocedure('public.resolve_cashier_bank_return_intent_v2(jsonb,text)') IS NULL
 OR md5(replace(pg_get_functiondef('public.cashier_record_intent_bank_v2(uuid)'::regprocedure),chr(13),''))
  IS DISTINCT FROM 'e57ddaa52927dc0ea94d3198dc6d5eec' THEN
  RAISE EXCEPTION 'v04_verified_bank_route_parent_or_namespace_drift';END IF;
END $parent$;
CREATE FUNCTION public.cashier_route_verified_intent_bank_v2(p_bank_transaction_id uuid,p_auto_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bank_transactions%ROWTYPE;memo text;tags text[];legacy text;result jsonb;outcome text;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO b FROM public.bank_transactions WHERE id=p_bank_transaction_id FOR UPDATE;
 IF NOT FOUND OR b.provider IS DISTINCT FROM 'sepay' OR b.api_verified_at IS NULL
  OR b.transfer_type IS DISTINCT FROM 'in' OR b.amount IS NULL OR b.amount<=0 THEN
  RETURN jsonb_build_object('handled',true,'outcome','pending_review','legacy_routing_allowed',false);END IF;
 memo:=upper(coalesce(b.content,'')||' '||coalesce(b.txn_ref,''));
 -- VINQ is reserved. Malformed or mixed references must not fall into legacy auto-confirm.
 SELECT array_agg(DISTINCT x[1]) INTO tags FROM regexp_matches(memo,'\m(VINQ[0-9A-Z_-]*)\M','g') x;
 IF tags IS NULL THEN RETURN jsonb_build_object('handled',false,'legacy_routing_allowed',true);END IF;
 legacy:=public.sepay_parse_reference_code(memo);
 IF cardinality(tags)<>1 OR tags[1]!~'^VINQ[0-9A-F]{12}$'
  OR(legacy IS NOT NULL AND upper(legacy)<>tags[1]) THEN
  RETURN jsonb_build_object('handled',true,'outcome','pending_review','legacy_routing_allowed',false);END IF;
 IF p_auto_confirm IS NOT TRUE THEN
  RETURN jsonb_build_object('handled',true,'outcome','pending_auto_disabled','legacy_routing_allowed',false);END IF;
 result:=public.cashier_record_intent_bank_v2(b.id);
 IF result->>'handled' IS DISTINCT FROM 'true' OR result->>'ok' IS DISTINCT FROM 'true' THEN
  RETURN jsonb_build_object('handled',true,'outcome','pending_review','legacy_routing_allowed',false);END IF;
 outcome:=CASE WHEN result->>'replayed'='true' THEN 'already_recorded'
  WHEN result->>'admission_state'='committed' AND(result->>'unallocated')::bigint>0 THEN 'surplus_received'
  WHEN result->>'admission_state'='committed' THEN 'paid_waiting_seat' ELSE 'partial_received' END;
 RETURN jsonb_build_object('handled',true,'outcome',outcome,'legacy_routing_allowed',false,
  'intent_id',result->'intent_id','registration_id',result->'registration_id');
END $$;
REVOKE ALL ON FUNCTION public.cashier_route_verified_intent_bank_v2(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_route_verified_intent_bank_v2(uuid,boolean) TO service_role;
COMMIT;
