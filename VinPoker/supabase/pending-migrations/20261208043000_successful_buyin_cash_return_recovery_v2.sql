-- CLI scaffold 20261207155948. WIP, NO production approval.
-- Quiesce/drain all cash writers, including old direct returns, before apply.
-- Retain original money/return facts and the shared cash receipt/tombstone namespace.
-- Recovery: stop writers and forward repair; never delete a receipt to retry cash.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('private.v04_return_cash_core_v1(uuid,bigint,uuid,text,text,text)') IS NOT NULL
 OR to_regprocedure('private.v04_return_cash_command_v1(jsonb,text)') IS NOT NULL
 OR to_regprocedure('public.resolve_cashier_return_cash_intent_v2(jsonb,text)') IS NOT NULL
 OR to_regprocedure('public.cashier_get_unallocated_cash_return_v2(uuid)') IS NOT NULL
 OR to_regprocedure('public.cashier_registration_payment_summary_v2(uuid)') IS NULL
 OR md5(replace(pg_get_functiondef('public.cashier_return_unallocated_cash_v2(uuid,bigint,uuid,text,text,text)'::regprocedure),chr(13),''))
  IS DISTINCT FROM 'a1e44e87f3fe376eb31072c71343c56d' THEN
  RAISE EXCEPTION 'v04_return_recovery_parent_or_namespace_drift';END IF;
 -- Preserve the qualified return producer byte-for-byte under a private name.
 EXECUTE replace(pg_get_functiondef('public.cashier_return_unallocated_cash_v2(uuid,bigint,uuid,text,text,text)'::regprocedure),
  'FUNCTION public.cashier_return_unallocated_cash_v2(', 'FUNCTION private.v04_return_cash_core_v1(');
END $parent$;
REVOKE ALL ON FUNCTION private.v04_return_cash_core_v1(uuid,bigint,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.v04_return_cash_command_v1(p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;canonical jsonb;
 prior record;returned private.v04_cash_return_requests_v1%ROWTYPE;result jsonb;outcome text;
 v_amount bigint;v_request uuid;v_reason text;v_evidence text;v_return_action text;
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN('read','record','cancel') THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>10 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_intent) k
  WHERE k NOT IN('workflow','actor_id','club_id','tournament_id','buyin_intent_id','amount','request_id','return_action','reason','evidence'))
  OR p_intent->>'workflow' IS DISTINCT FROM 'v04_cash_return_v2'
  OR jsonb_typeof(p_intent->'amount') IS DISTINCT FROM 'number'
  OR jsonb_typeof(p_intent->'reason') IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'evidence') IS DISTINCT FROM 'string'
  OR p_intent->>'return_action' IS NULL OR p_intent->>'return_action' NOT IN('return_surplus','cancel_intent') THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 IF actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF (p_intent->>'amount')::numeric NOT BETWEEN 1 AND 9007199254740991
  OR trunc((p_intent->>'amount')::numeric)<>(p_intent->>'amount')::numeric THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 v_amount:=(p_intent->>'amount')::bigint;v_request:=(p_intent->>'request_id')::uuid;
 v_reason:=btrim(p_intent->>'reason');v_evidence:=btrim(p_intent->>'evidence');v_return_action:=p_intent->>'return_action';
 IF v_request IS NULL OR length(v_reason) NOT BETWEEN 8 AND 2000 OR length(v_evidence) NOT BETWEEN 8 AND 2000 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=(p_intent->>'buyin_intent_id')::uuid;
 IF NOT FOUND OR i.club_id IS DISTINCT FROM (p_intent->>'club_id')::uuid
  OR i.tournament_id IS DISTINCT FROM (p_intent->>'tournament_id')::uuid
  OR NOT public.is_club_cashier(actor,i.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 canonical:=jsonb_build_object('workflow','v04_cash_return_v2','actor_id',actor,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'buyin_intent_id',i.id,'amount',v_amount,'request_id',v_request,
  'return_action',v_return_action,'reason',v_reason,'evidence',v_evidence);
 IF p_action<>'read' THEN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('cashier-cash-v2:'||i.club_id::text||':'||v_request::text,0)) THEN
   RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');END IF;
  PERFORM 1 FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
  SELECT * INTO i FROM private.v04_intents_v1 WHERE id=i.id FOR UPDATE;
  IF NOT public.is_club_cashier(actor,i.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 END IF;
 SELECT * INTO prior FROM floor_private.floor_table_v3_existing_receipt(actor,'cashier_cash_buyin_v2',v_request);
 IF FOUND THEN
  IF prior.request_fingerprint::jsonb IS DISTINCT FROM canonical THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  RETURN prior.result;
 END IF;
 SELECT * INTO returned FROM private.v04_cash_return_requests_v1 WHERE club_id=i.club_id AND request_id=v_request;
 IF FOUND THEN
  IF returned.actor_id IS DISTINCT FROM actor OR returned.intent_id IS DISTINCT FROM i.id
   OR returned.amount IS DISTINCT FROM v_amount OR returned.action IS DISTINCT FROM v_return_action
   OR returned.reason IS DISTINCT FROM v_reason OR returned.evidence IS DISTINCT FROM v_evidence THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  result:=private.v04_intent_receipt_v1(i.id)||jsonb_build_object('return_movement_id',returned.return_movement_id,'replayed',true);
  outcome:='recorded';
 ELSIF p_action='read' THEN
  RETURN jsonb_build_object('ok',true,'status','unknown','intent',canonical);
 ELSIF p_action='cancel' THEN
  result:=jsonb_build_object('ok',false,'error','cash_intent_cancelled');outcome:='cancelled';
 ELSE
  result:=private.v04_return_cash_core_v1(i.id,v_amount,v_request,v_return_action,v_reason,v_evidence);
  IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
  IF jsonb_typeof(result->'ok') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'invalid_cash_return_outcome';END IF;
  outcome:=CASE WHEN result->>'ok'='true' THEN 'recorded' ELSE 'rejected' END;
 END IF;
 IF outcome='recorded' AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
  JOIN private.v04_cash_return_requests_v1 q ON q.return_movement_id=m.id
  WHERE q.club_id=i.club_id AND q.request_id=v_request AND q.intent_id=i.id AND q.actor_id=actor
   AND q.amount=v_amount AND q.action=v_return_action AND q.reason=v_reason AND q.evidence=v_evidence
   AND m.club_id=i.club_id AND m.tournament_id=i.tournament_id AND m.v04_intent_id=i.id
   AND m.actor_id=actor AND m.amount=v_amount AND m.method='cash' AND m.direction='out'
   AND m.purpose='buyin_deposit_return_v2' AND m.applied_amount=0 AND m.id=(result->>'return_movement_id')::uuid) THEN
  RAISE EXCEPTION 'cash_return_without_matching_movement';END IF;
 result:=jsonb_build_object('ok',true,'status',outcome,'intent',canonical,'result',result);
 IF p_action<>'read' THEN
  PERFORM floor_private.floor_table_v3_save_receipt(actor,'cashier_cash_buyin_v2',v_request,canonical::text,result);
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.v04_return_cash_command_v1(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.cashier_get_unallocated_cash_return_v2(p_intent_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;available bigint;receipt jsonb;BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND OR NOT public.is_club_cashier(auth.uid(),i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT coalesce(sum(m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
  -coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0)),0)
 INTO available FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id
  AND m.purpose='buyin_deposit_v2' AND m.method='cash' AND m.direction='in';
 receipt:=private.v04_intent_receipt_v1(i.id);
 IF available NOT BETWEEN 0 AND 9007199254740991 OR available>(receipt->>'unallocated')::bigint THEN
  RAISE EXCEPTION 'invalid_available_cash_return' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('ok',true,'workflow','v04_cash_return_available_v2','intent_id',i.id,
  'club_id',i.club_id,'tournament_id',i.tournament_id,'available_cash',available,'total_unallocated',receipt->'unallocated');
END $$;
REVOKE ALL ON FUNCTION public.cashier_get_unallocated_cash_return_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_get_unallocated_cash_return_v2(uuid) TO authenticated;

CREATE FUNCTION public.resolve_cashier_return_cash_intent_v2(p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
BEGIN RETURN private.v04_return_cash_command_v1(p_intent,p_action);
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');
 WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END $$;
REVOKE ALL ON FUNCTION public.resolve_cashier_return_cash_intent_v2(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_return_cash_intent_v2(jsonb,text) TO authenticated;

-- Original public signature must honor exactly the same cancellation fence.
CREATE OR REPLACE FUNCTION public.cashier_return_unallocated_cash_v2(p_intent_id uuid,p_amount bigint,p_request_id uuid,
 p_action text,p_reason text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;command jsonb;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 command:=private.v04_return_cash_command_v1(jsonb_build_object('workflow','v04_cash_return_v2','actor_id',auth.uid(),
  'club_id',i.club_id,'tournament_id',i.tournament_id,'buyin_intent_id',p_intent_id,'amount',p_amount,
  'request_id',p_request_id,'return_action',p_action,'reason',p_reason,'evidence',p_evidence),'record');
 RETURN CASE WHEN command->>'ok'='true' THEN command->'result' ELSE command END;
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');END $$;
COMMIT;
