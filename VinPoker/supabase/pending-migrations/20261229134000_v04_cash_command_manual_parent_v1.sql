-- CRITICAL pending. Select this variant only for the manual bank + V04 paid parent.
-- Alternative to 20261208041000. Drain cash writers and keep V04 inactive.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE private.v04_settings_v1, private.v04_intents_v1, public.cashier_buyin_movements IN SHARE ROW EXCLUSIVE MODE;
DO $unused$
BEGIN
 IF current_user<>'postgres' OR EXISTS (SELECT FROM private.v04_settings_v1 WHERE enabled)
   OR EXISTS (SELECT FROM private.v04_intents_v1)
   OR EXISTS (SELECT FROM public.cashier_buyin_movements WHERE v04_intent_id IS NOT NULL)
 THEN RAISE EXCEPTION 'v04_cash_command_in_use'; END IF;
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure
   AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
   AND md5(replace(pg_get_functiondef(oid),chr(13),''))='695b0615d711c7975ff4e18c94904de5')
 THEN RAISE EXCEPTION 'v04_cash_command_manual_parent_drift'; END IF;
END $unused$;
DO $parent$ DECLARE item record;BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public.resolve_cashier_funding_cash_intent_v2(jsonb,text)') IS NOT NULL
 OR to_regprocedure('private.v04_cash_command_v1(uuid,bigint,uuid,text)') IS NOT NULL
 OR to_regprocedure('public.cashier_intent_worklist_v2(uuid,uuid,text,text,integer,integer)') IS NULL THEN
 RAISE EXCEPTION 'v04_cash_command_namespace_or_parent_drift';END IF;
 FOR item IN SELECT * FROM(VALUES
 ('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)','695b0615d711c7975ff4e18c94904de5'),
 ('public.resolve_cashier_cash_buyin_intent_v1(jsonb,text)','0a7010480ec7e1bf5bc1d889757fb412'),
 ('floor_private.cashier_cash_existing_intent_v1(uuid,uuid,uuid,uuid,bigint,uuid)','103e2e059ee3e05f6686248710e41cf4'),
 ('public.cashier_record_intent_cash_v2(uuid,bigint,uuid)','6a2b3574a6dc614085436f85b1fa5a17'),
 ('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)','03c0cd27b41ef7eff9ab27af1e10a6e1'),
 ('floor_private.floor_table_v3_existing_receipt(uuid,text,uuid)','b36883a4b7e4249af756400c2849cffc'),
 ('floor_private.floor_table_v3_save_receipt(uuid,text,uuid,text,jsonb)','908e103b6531f09540f4edb5d09e35ee'))v(signature,hash) LOOP
  IF md5(replace(pg_get_functiondef(item.signature::regprocedure),chr(13),'')) IS DISTINCT FROM item.hash THEN
   RAISE EXCEPTION 'v04_cash_command_source_drift: %',item.signature;END IF;
 END LOOP;
END $parent$;
CREATE FUNCTION private.v04_cash_command_v1(p_id uuid,p_amount bigint,p_request uuid,p_action text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;canonical jsonb;
 prior record;m public.cashier_buyin_movements%ROWTYPE;result jsonb;outcome text;
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF p_request IS NULL OR p_action IS NULL OR p_action NOT IN('read','record','cancel')
 OR p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_id;
 IF NOT FOUND OR NOT public.is_club_cashier(actor,i.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 canonical:=jsonb_build_object('workflow','v04_funding_v2','actor_id',actor,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'buyin_intent_id',i.id,'amount',p_amount,'request_id',p_request);
 IF p_action<>'read' THEN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('cashier-cash-v2:'||i.club_id::text||':'||p_request::text,0)) THEN
   RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');END IF;
  PERFORM 1 FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
  SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_id FOR UPDATE;
  IF NOT public.is_club_cashier(actor,i.club_id) THEN
   RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 END IF;
 SELECT * INTO prior FROM floor_private.floor_table_v3_existing_receipt(actor,'cashier_cash_buyin_v2',p_request);
 IF FOUND THEN
  IF prior.request_fingerprint::jsonb IS DISTINCT FROM canonical THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  RETURN prior.result;
 END IF;
 SELECT * INTO m FROM public.cashier_buyin_movements WHERE club_id=i.club_id AND idempotency_key='v04cash:'||p_request::text;
 IF FOUND THEN
  IF m.actor_id IS DISTINCT FROM actor OR m.tournament_id IS DISTINCT FROM i.tournament_id
   OR m.v04_intent_id IS DISTINCT FROM i.id OR m.amount IS DISTINCT FROM p_amount
   OR m.method<>'cash' OR m.direction<>'in' OR m.purpose<>'buyin_deposit_v2' OR m.applied_amount<>0 THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');END IF;
  result:=private.v04_intent_receipt_v1(i.id)||jsonb_build_object('movement_id',m.id,'already_recorded',true);
  outcome:='recorded';
 ELSIF p_action='read' THEN
  RETURN jsonb_build_object('ok',true,'status','unknown','intent',canonical);
 ELSIF p_action='cancel' THEN
  result:=jsonb_build_object('ok',false,'error','cash_intent_cancelled');outcome:='cancelled';
 ELSE
  result:=private.v04_record_funding_v1(i.id,'cash',p_amount,'v04cash:'||p_request::text,actor,NULL);
  -- The shared writer may wait on the till after its initial authority check.
  -- Abort the whole transaction if the cashier was revoked during that wait.
  IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
  IF jsonb_typeof(result->'ok') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'invalid_cash_core_outcome';END IF;
  outcome:=CASE WHEN result->>'ok'='true' THEN 'recorded' ELSE 'rejected' END;
  IF outcome='recorded' AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements bm
   WHERE bm.club_id=i.club_id AND bm.tournament_id=i.tournament_id AND bm.v04_intent_id=i.id
   AND bm.actor_id=actor AND bm.amount=p_amount AND bm.idempotency_key='v04cash:'||p_request::text
   AND bm.method='cash' AND bm.direction='in' AND bm.purpose='buyin_deposit_v2' AND bm.applied_amount=0
   AND bm.id=(result->>'movement_id')::uuid) THEN RAISE EXCEPTION 'cash_record_without_movement';END IF;
 END IF;
 result:=jsonb_build_object('ok',true,'status',outcome,'intent',canonical,'result',result);
 IF p_action<>'read' THEN
  PERFORM floor_private.floor_table_v3_save_receipt(actor,'cashier_cash_buyin_v2',p_request,canonical::text,result);
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.v04_cash_command_v1(uuid,bigint,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.resolve_cashier_funding_cash_intent_v2(p_intent jsonb,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;amount bigint;
BEGIN
 IF actor IS NULL OR coalesce(auth.jwt()->>'role','')<>'authenticated' THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>7 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_intent)k
 WHERE k NOT IN('workflow','actor_id','club_id','tournament_id','buyin_intent_id','amount','request_id'))
 OR p_intent->>'workflow' IS DISTINCT FROM 'v04_funding_v2'
 OR jsonb_typeof(p_intent->'amount') IS DISTINCT FROM 'number' THEN RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 IF actor IS DISTINCT FROM (p_intent->>'actor_id')::uuid THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF (p_intent->>'amount')::numeric NOT BETWEEN 1 AND 9007199254740991
 OR trunc((p_intent->>'amount')::numeric)<>(p_intent->>'amount')::numeric THEN RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');END IF;
 amount:=(p_intent->>'amount')::bigint;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=(p_intent->>'buyin_intent_id')::uuid;
 IF NOT FOUND OR i.club_id IS DISTINCT FROM (p_intent->>'club_id')::uuid
 OR i.tournament_id IS DISTINCT FROM (p_intent->>'tournament_id')::uuid THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 RETURN private.v04_cash_command_v1(i.id,amount,(p_intent->>'request_id')::uuid,p_action);
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');
 WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN jsonb_build_object('ok',false,'error','invalid_cash_intent');
END $$;
REVOKE ALL ON FUNCTION public.resolve_cashier_funding_cash_intent_v2(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_funding_cash_intent_v2(jsonb,text) TO authenticated;

-- Direct callers share the exact receipt/tombstone, not a route around cancellation.
CREATE OR REPLACE FUNCTION public.cashier_record_intent_cash_v2(p_intent_id uuid,p_amount bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='250ms' AS $$
DECLARE command jsonb;BEGIN
 command:=private.v04_cash_command_v1(p_intent_id,p_amount,p_request_id,'record');
 RETURN CASE WHEN command->>'ok'='true' THEN command->'result' ELSE command END;
EXCEPTION WHEN lock_not_available THEN RETURN jsonb_build_object('ok',false,'error','cash_intent_busy');
END $$;
DO $result$
DECLARE item record;
BEGIN
 FOR item IN SELECT * FROM (VALUES
   ('public.cashier_record_intent_cash_v2(uuid,bigint,uuid)','1cb8fc43999cb5d05be7e4a068015306',true),
   ('public.resolve_cashier_funding_cash_intent_v2(jsonb,text)','84fee023dd65980015ed84394b512eea',true),
   ('private.v04_cash_command_v1(uuid,bigint,uuid,text)','de37ded35074c0764b4bb5f9c1b1876a',false)
 ) AS expected(signature,digest,definer) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(item.signature)
   AND p.proowner='postgres'::regrole AND p.prosecdef=item.definer
   AND p.proacl::text=CASE WHEN item.definer THEN '{postgres=X/postgres,authenticated=X/postgres}' ELSE '{postgres=X/postgres}' END
   AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_cash_command_result_drift %',item.signature; END IF;
 END LOOP;
END $result$;
COMMIT;
