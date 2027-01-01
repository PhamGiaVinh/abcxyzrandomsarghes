-- CLI scaffold 20261207174010. WIP; NO production approval.
-- Cashier-only candidate read. Selecting a row never records or promises payment.
-- Rollback: stop this consumer/revoke this signature; retain all bank/money facts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres'
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='cashier_intent_bank_candidates_v2')
 OR md5(replace(pg_get_functiondef('public.resolve_cashier_funding_bank_intent_v2(jsonb,text)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '64a8718010a5d573208842b2069b8060' THEN
  RAISE EXCEPTION 'v04_bank_candidates_parent_or_namespace_drift';END IF;
END $parent$;
CREATE FUNCTION public.cashier_intent_bank_candidates_v2(p_intent_id uuid,p_query text DEFAULT '',p_page integer DEFAULT 0,p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;
 enabled boolean;term text;result jsonb;
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND OR NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_query IS NULL OR length(p_query)>120 OR p_page IS NULL OR p_page NOT BETWEEN 0 AND 10000
  OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_candidate_query');END IF;
 term:=lower(btrim(p_query));
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id;
 enabled:=coalesce((SELECT s.enabled FROM private.v04_settings_v1 s WHERE s.club_id=i.club_id),false)
  AND public.cashier_tour_active_v1(i.club_id) AND i.status IN('open','funding') AND i.expires_at>statement_timestamp()
  AND t.club_id=i.club_id AND t.status NOT IN('completed','cancelled') AND NOT public.is_tournament_registration_closed(t.id)
  AND EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.player_id=i.player_id AND a.quote_hash=i.quote_hash)
  AND (i.quote->>'buy_in')::bigint IS NOT DISTINCT FROM t.buy_in::bigint
  AND (i.quote->>'rake')::bigint IS NOT DISTINCT FROM coalesce(t.rake_amount,0)::bigint
  AND (i.quote->>'service_fee')::bigint IS NOT DISTINCT FROM coalesce(t.service_fee_amount,0)::bigint;
 WITH candidates AS MATERIALIZED(
  SELECT b.id AS bank_transaction_id,b.provider_txn_id,b.amount,right(b.account_number,4) AS account_last4,
   left(coalesce(b.content,''),2000) AS content,left(b.txn_ref,2000) AS txn_ref,b.occurred_at,b.api_verified_at,b.created_at
  FROM public.bank_transactions b
  CROSS JOIN LATERAL(SELECT upper(coalesce(b.content,'')||' '||coalesce(b.txn_ref,'')) AS memo) text
  CROSS JOIN LATERAL(SELECT array_agg(DISTINCT x[1]) AS tags FROM regexp_matches(text.memo,'\m(VINQ[0-9A-Z_-]*)\M','g') x) refs
  WHERE b.provider='sepay' AND b.transfer_type='in' AND b.api_verified_at IS NOT NULL
   AND b.amount BETWEEN 1 AND 9007199254740991 AND b.status='unmatched'
   AND (b.club_id IS NULL OR b.club_id=i.club_id)
   AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m WHERE m.bank_transaction_id=b.id)
   AND EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.account_number=b.account_number AND a.is_active AND a.club_id=i.club_id)
   AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.account_number=b.account_number AND a.is_active AND a.club_id IS NOT NULL AND a.club_id<>i.club_id)
   AND (refs.tags IS NULL OR (cardinality(refs.tags)=1 AND refs.tags[1]=i.reference_code))
   AND text.memo!~'\m(VINREG|REENTRY|FNB)'
   AND (term='' OR strpos(lower(b.id::text||' '||b.provider_txn_id||' '||coalesce(b.content,'')||' '||coalesce(b.txn_ref,'')),term)>0)
 ), selected AS(SELECT * FROM candidates ORDER BY created_at DESC,bank_transaction_id OFFSET p_page*p_limit LIMIT p_limit)
 SELECT jsonb_build_object('ok',true,'workflow','v04_bank_candidates_v2','intent_id',i.id,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'enabled',coalesce(enabled,false),'updated_at',statement_timestamp(),
  'page',p_page,'limit',p_limit,'query',p_query,'total',(SELECT count(*) FROM candidates),
  'rows',coalesce((SELECT jsonb_agg(to_jsonb(s)-'created_at' ORDER BY s.created_at DESC,s.bank_transaction_id)FROM selected s),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.cashier_intent_bank_candidates_v2(uuid,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_intent_bank_candidates_v2(uuid,text,integer,integer) TO authenticated;
COMMIT;
