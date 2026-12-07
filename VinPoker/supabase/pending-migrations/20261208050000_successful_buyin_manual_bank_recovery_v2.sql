-- CLI scaffold 20261207172112. WIP; NO production approval.
-- Human bookkeeping of provider-verified incoming money; never initiates a transfer.
-- Rollback: stop this consumer/revoke this signature in a forward migration.
-- Preserve movements, allocations, quota, command receipts and cancellation tombstones.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres'
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='resolve_cashier_funding_bank_intent_v2')
 OR md5(replace(pg_get_functiondef('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '03c0cd27b41ef7eff9ab27af1e10a6e1'
 OR md5(replace(pg_get_functiondef('public.cashier_route_verified_intent_bank_v2(uuid,boolean)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '5deb05476792c30871a5b6aed765dc0b'
 OR md5(replace(pg_get_functiondef('floor_private.floor_table_v3_existing_receipt(uuid,text,uuid)'::regprocedure),chr(13),''))
  IS DISTINCT FROM 'b36883a4b7e4249af756400c2849cffc'
 OR md5(replace(pg_get_functiondef('floor_private.floor_table_v3_save_receipt(uuid,text,uuid,text,jsonb)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '908e103b6531f09540f4edb5d09e35ee' THEN
  RAISE EXCEPTION 'v04_manual_bank_parent_or_namespace_drift';END IF;
END $parent$;

CREATE FUNCTION public.resolve_cashier_funding_bank_intent_v2(p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;b public.bank_transactions%ROWTYPE;
 canonical jsonb;prior record;result jsonb;outcome text;request uuid;bank_id uuid;amount bigint;
 reason text;evidence text;club_count integer;bank_club uuid;memo text;tags text[];
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR p_action IS NULL
  OR p_action NOT IN('read','record','cancel') THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_funding_intent');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>10
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_intent) k WHERE k NOT IN
   ('workflow','actor_id','club_id','tournament_id','buyin_intent_id','bank_transaction_id','amount','request_id','reason','evidence'))
  OR p_intent->>'workflow' IS DISTINCT FROM 'v04_bank_funding_v2'
  OR jsonb_typeof(p_intent->'amount') IS DISTINCT FROM 'number'
  OR jsonb_typeof(p_intent->'reason') IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'evidence') IS DISTINCT FROM 'string' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_funding_intent');END IF;
 IF actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF (p_intent->>'amount')::numeric NOT BETWEEN 1 AND 9007199254740991
  OR trunc((p_intent->>'amount')::numeric)<>(p_intent->>'amount')::numeric THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_funding_intent');END IF;
 request:=(p_intent->>'request_id')::uuid;bank_id:=(p_intent->>'bank_transaction_id')::uuid;
 amount:=(p_intent->>'amount')::bigint;reason:=btrim(p_intent->>'reason');evidence:=btrim(p_intent->>'evidence');
 IF request IS NULL OR bank_id IS NULL OR length(reason) NOT BETWEEN 8 AND 2000
  OR length(evidence) NOT BETWEEN 8 AND 2000 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_funding_intent');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=(p_intent->>'buyin_intent_id')::uuid;
 IF NOT FOUND OR i.club_id IS DISTINCT FROM (p_intent->>'club_id')::uuid
  OR i.tournament_id IS DISTINCT FROM (p_intent->>'tournament_id')::uuid
  OR NOT public.is_club_cashier(actor,i.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 canonical:=jsonb_build_object('workflow','v04_bank_funding_v2','actor_id',actor,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'buyin_intent_id',i.id,'bank_transaction_id',bank_id,'amount',amount,
  'request_id',request,'reason',reason,'evidence',evidence);
 -- Share the existing money-command journal and club/request mutex. A read cannot
 -- overtake the same in-flight commit and mistake lost ACK for permission to retry a new key.
 IF NOT pg_try_advisory_xact_lock(hashtextextended('cashier-cash-v2:'||i.club_id::text||':'||request::text,0)) THEN
  RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');END IF;
 IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM floor_private.floor_table_v3_existing_receipt(actor,'cashier_cash_buyin_v2',request);
 IF FOUND THEN
  IF prior.request_fingerprint::jsonb IS DISTINCT FROM canonical THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  RETURN prior.result;
 END IF;
 IF p_action='read' THEN RETURN jsonb_build_object('ok',true,'status','unknown','intent',canonical);END IF;
 IF p_action='cancel' THEN
  -- Cancels only this uncommitted human command, never the bank transfer or automatic worker.
  result:=jsonb_build_object('ok',false,'error','bank_funding_command_cancelled');outcome:='cancelled';
 ELSE
  -- Same bank -> tournament -> intent order as the service writer. Never spoof its role.
  SELECT * INTO b FROM public.bank_transactions WHERE id=bank_id FOR UPDATE;
  IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
  IF b.id IS NULL OR b.provider IS DISTINCT FROM 'sepay' OR b.api_verified_at IS NULL
   OR b.transfer_type IS DISTINCT FROM 'in' OR b.amount IS NULL OR b.amount<=0 THEN
   result:=jsonb_build_object('ok',false,'error','bank_not_verified_incoming');
  ELSE
   SELECT count(DISTINCT a.club_id),min(a.club_id::text)::uuid INTO club_count,bank_club
    FROM public.platform_bank_accounts a WHERE a.account_number=b.account_number AND a.is_active AND a.club_id IS NOT NULL;
   IF club_count<>1 OR bank_club IS DISTINCT FROM i.club_id
    OR (b.club_id IS NOT NULL AND b.club_id IS DISTINCT FROM i.club_id) THEN
    result:=jsonb_build_object('ok',false,'error','bank_account_scope_mismatch');
   ELSIF b.amount IS DISTINCT FROM amount THEN
    result:=jsonb_build_object('ok',false,'error','bank_snapshot_changed');
   ELSIF EXISTS(SELECT 1 FROM public.cashier_buyin_movements m WHERE m.bank_transaction_id=b.id)
    OR b.status IS DISTINCT FROM 'unmatched' THEN
    result:=jsonb_build_object('ok',false,'error','bank_receipt_already_recorded_or_not_actionable');
   ELSE
    memo:=upper(coalesce(b.content,'')||' '||coalesce(b.txn_ref,''));
    SELECT array_agg(DISTINCT x[1]) INTO tags FROM regexp_matches(memo,'\m(VINQ[0-9A-Z_-]*)\M','g') x;
    -- Missing reference is an explicit human match. Conflicting/malformed references
    -- require separate review; a free-text reason never overrides another promise.
    IF (tags IS NOT NULL AND (cardinality(tags)<>1 OR tags[1] IS DISTINCT FROM i.reference_code))
     OR memo~'\m(VINREG|REENTRY|FNB)' THEN
     result:=jsonb_build_object('ok',false,'error','bank_reference_requires_review');
    ELSE
     result:=private.v04_record_funding_v1(i.id,'bank',b.amount,'v04bank:'||b.id::text,actor,b.id);
     -- The core may wait on the tournament/intent. Current authority is mandatory at commit.
     IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
     IF result->>'ok'='true' THEN
      SELECT count(DISTINCT a.club_id),min(a.club_id::text)::uuid INTO club_count,bank_club
       FROM public.platform_bank_accounts a WHERE a.account_number=b.account_number AND a.is_active AND a.club_id IS NOT NULL;
      IF club_count<>1 OR bank_club IS DISTINCT FROM i.club_id THEN
       RAISE EXCEPTION 'bank_account_scope_changed' USING ERRCODE='42501';END IF;
      IF NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m WHERE m.id=(result->>'movement_id')::uuid
       AND m.bank_transaction_id=b.id AND m.v04_intent_id=i.id AND m.club_id=i.club_id
       AND m.tournament_id=i.tournament_id AND m.actor_id=actor AND m.amount=b.amount AND m.applied_amount=0
       AND m.method='bank' AND m.direction='in' AND m.purpose='buyin_deposit_v2'
       AND m.idempotency_key='v04bank:'||b.id::text) THEN RAISE EXCEPTION 'bank_record_without_original_movement';END IF;
      UPDATE public.bank_transactions SET status='matched',processed_at=clock_timestamp(),club_id=i.club_id WHERE id=b.id;
     END IF;
    END IF;
   END IF;
  END IF;
  IF jsonb_typeof(result->'ok') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'invalid_bank_funding_outcome';END IF;
  outcome:=CASE WHEN result->>'ok'='true' THEN 'recorded' ELSE 'rejected' END;
 END IF;
 result:=jsonb_build_object('ok',true,'status',outcome,'intent',canonical,'result',result);
 PERFORM floor_private.floor_table_v3_save_receipt(actor,'cashier_cash_buyin_v2',request,canonical::text,result);
 RETURN result;
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');
 WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_funding_intent');
END $$;
REVOKE ALL ON FUNCTION public.resolve_cashier_funding_bank_intent_v2(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_funding_bank_intent_v2(jsonb,text) TO authenticated;
COMMIT;
