-- CLI scaffold 20261207162538. WIP, NO production approval.
-- Records an already executed outside-bank transfer; never initiates a transfer.
-- No cancel action: an outside-bank transfer cannot be undone by deleting an ACK.
-- Recovery: retain all original bank facts and command receipts; forward repair.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public.resolve_cashier_bank_return_intent_v2(jsonb,text)') IS NOT NULL
 OR to_regprocedure('public.resolve_cashier_return_cash_intent_v2(jsonb,text)') IS NULL
 OR md5(replace(pg_get_functiondef('public.cashier_get_unallocated_bank_return_v2(uuid)'::regprocedure),chr(13),''))
  IS DISTINCT FROM 'a130d94a77c9eb2919d471fa41ec5c7c'
 OR md5(replace(pg_get_functiondef('public.cashier_complete_unallocated_bank_return_v2(uuid,text,text)'::regprocedure),chr(13),''))
  IS DISTINCT FROM '38297f09cbdeea4ed558428b7f5c216f' THEN
  RAISE EXCEPTION 'v04_bank_ack_parent_or_namespace_drift';END IF;
END $parent$;

CREATE OR REPLACE FUNCTION public.cashier_get_unallocated_bank_return_v2(p_intent_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;result jsonb;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF auth.uid() IS NULL OR NOT FOUND OR NOT public.is_club_cashier(auth.uid(),i.club_id) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 result:=private.v04_bank_return_review_receipt_v1(i.id);
 RETURN coalesce(result,jsonb_build_object('ok',true,'status','none','intent_id',i.id,'club_id',i.club_id))
  ||jsonb_build_object('tournament_id',i.tournament_id);
END $$;

CREATE FUNCTION public.resolve_cashier_bank_return_intent_v2(p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;q private.v04_bank_return_requests_v1%ROWTYPE;
 done private.v04_bank_return_completions_v1%ROWTYPE;prior record;canonical jsonb;result jsonb;outcome text;
 v_amount bigint;v_request uuid;v_reference text;v_evidence text;
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN('read','record') THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_ack_intent');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>10 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_intent) k
  WHERE k NOT IN('workflow','actor_id','club_id','tournament_id','buyin_intent_id','bank_return_request_id',
   'amount','request_id','bank_reference','evidence'))
  OR p_intent->>'workflow' IS DISTINCT FROM 'v04_bank_return_v2'
  OR jsonb_typeof(p_intent->'amount') IS DISTINCT FROM 'number'
  OR jsonb_typeof(p_intent->'bank_reference') IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'evidence') IS DISTINCT FROM 'string' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_ack_intent');END IF;
 IF actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF (p_intent->>'amount')::numeric NOT BETWEEN 1 AND 9007199254740991
  OR trunc((p_intent->>'amount')::numeric)<>(p_intent->>'amount')::numeric THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_ack_intent');END IF;
 v_amount:=(p_intent->>'amount')::bigint;v_request:=(p_intent->>'request_id')::uuid;
 v_reference:=btrim(p_intent->>'bank_reference');v_evidence:=btrim(p_intent->>'evidence');
 IF v_request IS NULL OR length(v_reference) NOT BETWEEN 4 AND 2000 OR length(v_evidence) NOT BETWEEN 8 AND 2000 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_ack_intent');END IF;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE id=(p_intent->>'bank_return_request_id')::uuid;
 IF NOT FOUND OR NOT public.is_club_cashier(actor,q.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
 IF NOT FOUND OR i.id IS DISTINCT FROM (p_intent->>'buyin_intent_id')::uuid
  OR i.club_id IS DISTINCT FROM q.club_id OR i.club_id IS DISTINCT FROM (p_intent->>'club_id')::uuid
  OR i.tournament_id IS DISTINCT FROM (p_intent->>'tournament_id')::uuid OR q.amount IS DISTINCT FROM v_amount THEN
  RETURN jsonb_build_object('ok',false,'error','bank_ack_scope_mismatch');END IF;
 canonical:=jsonb_build_object('workflow','v04_bank_return_v2','actor_id',actor,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'buyin_intent_id',i.id,'bank_return_request_id',q.id,'amount',v_amount,
  'request_id',v_request,'bank_reference',v_reference,'evidence',v_evidence);
 IF p_action='record' AND NOT pg_try_advisory_xact_lock(hashtextextended('cashier-cash-v2:'||i.club_id::text||':'||v_request::text,0)) THEN
  RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');END IF;
 SELECT * INTO prior FROM floor_private.floor_table_v3_existing_receipt(actor,'cashier_cash_buyin_v2',v_request);
 IF FOUND THEN
  IF prior.request_fingerprint::jsonb IS DISTINCT FROM canonical THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  RETURN prior.result;
 END IF;
 SELECT * INTO done FROM private.v04_bank_return_completions_v1 WHERE request_id=q.id;
 IF FOUND THEN
  IF done.paid_by IS DISTINCT FROM actor THEN
   result:=jsonb_build_object('ok',false,'error','bank_return_already_recorded_by_another_actor');outcome:='rejected';
  ELSIF done.bank_reference IS DISTINCT FROM v_reference OR done.evidence IS DISTINCT FROM v_evidence THEN
   result:=jsonb_build_object('ok',false,'error','request_conflict');outcome:='rejected';
  ELSE
   result:=private.v04_bank_return_review_receipt_v1(i.id);outcome:='recorded';
  END IF;
 ELSIF p_action='read' THEN
  RETURN jsonb_build_object('ok',true,'status','unknown','intent',canonical);
 ELSE
  -- Preserve the qualified producer's bank-reference BEFORE tour-lock order.
  result:=public.cashier_complete_unallocated_bank_return_v2(q.id,v_reference,v_evidence);
  IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
  IF jsonb_typeof(result->'ok') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'invalid_bank_ack_outcome';END IF;
  outcome:=CASE WHEN result->>'ok'='true' THEN 'recorded' ELSE 'rejected' END;
  SELECT * INTO done FROM private.v04_bank_return_completions_v1 WHERE request_id=q.id;
  IF outcome='recorded' AND done.paid_by IS DISTINCT FROM actor THEN
   result:=jsonb_build_object('ok',false,'error','bank_return_already_recorded_by_another_actor');outcome:='rejected';END IF;
 END IF;
 IF outcome='recorded' THEN
  IF done.request_id IS DISTINCT FROM q.id OR done.bank_reference IS DISTINCT FROM v_reference
   OR done.evidence IS DISTINCT FROM v_evidence OR done.paid_by IS DISTINCT FROM actor
   OR NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
    JOIN private.v04_bank_out_refs_v1 ref ON ref.movement_id=m.id
    WHERE m.id=done.movement_id AND m.club_id=i.club_id AND m.tournament_id=i.tournament_id AND m.v04_intent_id=i.id
     AND m.actor_id=actor AND m.method='bank' AND m.direction='out' AND m.purpose='buyin_deposit_return_v2'
     AND m.amount=v_amount AND m.applied_amount=0 AND ref.club_id=i.club_id AND ref.bank_reference=v_reference
     AND ref.kind='intent_return' AND ref.object_id=q.id AND ref.amount=v_amount AND ref.evidence=v_evidence) THEN
   RAISE EXCEPTION 'bank_ack_without_matching_payout';END IF;
  result:=result||jsonb_build_object('tournament_id',i.tournament_id,'movement_id',done.movement_id);
 END IF;
 result:=jsonb_build_object('ok',true,'status',outcome,'intent',canonical,'result',result);
 IF p_action='record' THEN
  PERFORM floor_private.floor_table_v3_save_receipt(actor,'cashier_cash_buyin_v2',v_request,canonical::text,result);
 END IF;
 RETURN result;
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');
 WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_bank_ack_intent');
END $$;
REVOKE ALL ON FUNCTION public.resolve_cashier_bank_return_intent_v2(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_bank_return_intent_v2(jsonb,text) TO authenticated;
COMMIT;
