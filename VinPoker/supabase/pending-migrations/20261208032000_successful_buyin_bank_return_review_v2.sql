-- WIP bank-return REVIEW only. A request is NOT an outgoing payment.
-- Completion/payout-reference integrity and final UI remain required before activation.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR (SELECT nspowner FROM pg_namespace WHERE nspname='private') IS DISTINCT FROM 'postgres'::regrole
 OR to_regclass('private.v04_bank_return_requests_v1') IS NOT NULL
 OR to_regclass('private.v04_bank_return_sources_v1') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE (n.nspname='private' AND p.proname IN('v04_bank_return_review_receipt_v1','v04_bank_return_review_check_v1'))
   OR(n.nspname='public' AND p.proname IN('cashier_request_unallocated_bank_return_v2','cashier_get_unallocated_bank_return_v2')))
 OR to_regclass('private.v04_cash_return_requests_v1') IS NULL THEN
 RAISE EXCEPTION 'v04_bank_review_namespace_or_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_immutable_v1()'::regprocedure),chr(13),''))<>'1183d7655a6a14dcaf455f26b1bcd7a2' THEN RAISE EXCEPTION 'v04_bank_review_function_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.is_club_cashier(uuid,uuid)'::regprocedure),chr(13),''))<>'7e84bab5c7fbf01cf80bb3e0b8f17ef6' THEN RAISE EXCEPTION 'v04_bank_review_function_parent_drift';END IF;
END $parent$;
CREATE TABLE private.v04_bank_return_requests_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),intent_id uuid NOT NULL UNIQUE REFERENCES private.v04_intents_v1(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),request_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN('return_surplus','cancel_intent')),
 amount bigint NOT NULL CHECK(amount>0 AND amount<=9007199254740991),
 reason text NOT NULL CHECK(length(btrim(reason))>=8),requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(club_id,request_id)
);
CREATE TABLE private.v04_bank_return_sources_v1(
 request_id uuid NOT NULL REFERENCES private.v04_bank_return_requests_v1(id),
 source_movement_id uuid NOT NULL REFERENCES public.cashier_buyin_movements(id),
 -- This is a checked snapshot. The original movement already owns the bank FK.
 -- No new bank-row FK lock under tour/intent locks: legacy order is bank -> tour.
 bank_transaction_id uuid NOT NULL,verified_at timestamptz NOT NULL,
 amount bigint NOT NULL CHECK(amount>0),PRIMARY KEY(request_id,source_movement_id)
);
ALTER TABLE private.v04_bank_return_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_bank_return_sources_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_bank_return_requests_v1,private.v04_bank_return_sources_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_bank_return_request_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_bank_return_requests_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE TRIGGER v04_bank_return_source_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_bank_return_sources_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();

CREATE FUNCTION private.v04_bank_return_review_check_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE key uuid;q private.v04_bank_return_requests_v1%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='v04_bank_return_requests_v1' THEN key:=NEW.id;ELSE key:=NEW.request_id;END IF;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE id=key;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
 IF q.club_id IS DISTINCT FROM i.club_id
 OR (SELECT coalesce(sum(s.amount),0) FROM private.v04_bank_return_sources_v1 s WHERE s.request_id=key)<>q.amount
 OR EXISTS(SELECT 1 FROM private.v04_bank_return_sources_v1 s
  JOIN public.cashier_buyin_movements m ON m.id=s.source_movement_id
  LEFT JOIN public.bank_transactions b ON b.id=m.bank_transaction_id
  WHERE s.request_id=key AND (m.v04_intent_id IS DISTINCT FROM i.id OR m.club_id IS DISTINCT FROM i.club_id
   OR m.tournament_id IS DISTINCT FROM i.tournament_id OR m.method<>'bank' OR m.direction<>'in' OR m.purpose<>'buyin_deposit_v2'
   OR s.bank_transaction_id IS DISTINCT FROM m.bank_transaction_id OR b.provider IS DISTINCT FROM 'sepay'
   OR b.transfer_type IS DISTINCT FROM 'in' OR b.amount IS DISTINCT FROM m.amount OR b.club_id IS DISTINCT FROM i.club_id
   OR b.api_verified_at IS DISTINCT FROM s.verified_at
   OR s.amount+coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)>m.amount)) THEN
 RAISE EXCEPTION 'v04_bank_return_review_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER v04_bank_return_request_check_v1 AFTER INSERT ON private.v04_bank_return_requests_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_return_review_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_return_source_check_v1 AFTER INSERT ON private.v04_bank_return_sources_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_return_review_check_v1();

CREATE FUNCTION private.v04_bank_return_review_receipt_v1(p_intent_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('ok',true,'status','pending_review','amount_paid',0,
  'bank_return_request_id',q.id,'request_id',q.request_id,'intent_id',q.intent_id,'club_id',q.club_id,
  'player_id',i.player_id,'amount',q.amount,'action',q.action,'reason',q.reason,'requested_at',q.requested_at,
  'source_receipts',coalesce((SELECT jsonb_agg(jsonb_build_object('movement_id',s.source_movement_id,
   'bank_transaction_id',s.bank_transaction_id,'amount',s.amount,'verified_at',s.verified_at) ORDER BY s.source_movement_id)
   FROM private.v04_bank_return_sources_v1 s WHERE s.request_id=q.id),'[]'::jsonb))
 FROM private.v04_bank_return_requests_v1 q JOIN private.v04_intents_v1 i ON i.id=q.intent_id WHERE q.intent_id=p_intent_id;
$$;
CREATE FUNCTION public.cashier_get_unallocated_bank_return_v2(p_intent_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;result jsonb;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF auth.uid() IS NULL OR NOT FOUND OR NOT public.is_club_cashier(auth.uid(),i.club_id) THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 result:=private.v04_bank_return_review_receipt_v1(i.id);
 RETURN coalesce(result,jsonb_build_object('ok',true,'status','none','intent_id',i.id,'club_id',i.club_id));
END $$;
CREATE FUNCTION public.cashier_request_unallocated_bank_return_v2(p_intent_id uuid,p_request_id uuid,p_action text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;
 q private.v04_bank_return_requests_v1%ROWTYPE;has_commit boolean;available bigint;new_id uuid:=gen_random_uuid();
BEGIN
 IF actor IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_action IS NULL OR p_action NOT IN('return_surplus','cancel_intent') OR length(btrim(coalesce(p_reason,'')))<8 THEN
 RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v04-bank-review:'||p_request_id::text,0));
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','intent_not_found');END IF;
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF i.club_id IS DISTINCT FROM t.club_id THEN RETURN jsonb_build_object('ok',false,'error','intent_context_requires_review');END IF;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE club_id=i.club_id AND request_id=p_request_id;
 IF FOUND AND (q.intent_id IS DISTINCT FROM i.id OR q.action<>p_action OR q.reason<>btrim(p_reason)) THEN
 RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE intent_id=i.id;
 IF FOUND THEN
  IF q.action<>p_action OR q.reason<>btrim(p_reason) THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_bank_return_review_receipt_v1(i.id)||jsonb_build_object('replayed',true);
 END IF;
 has_commit:=EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id);
 IF (has_commit AND p_action<>'return_surplus') OR (NOT has_commit AND p_action<>'cancel_intent')
 OR (NOT has_commit AND i.status NOT IN('open','funding','needs_review')) THEN
 RETURN jsonb_build_object('ok',false,'error','return_action_conflict');END IF;
 IF EXISTS(SELECT 1 FROM public.cashier_buyin_movements m LEFT JOIN public.bank_transactions b ON b.id=m.bank_transaction_id
  WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='bank' AND m.direction='in'
   AND (b.provider IS DISTINCT FROM 'sepay' OR b.transfer_type IS DISTINCT FROM 'in' OR b.api_verified_at IS NULL
    OR b.club_id IS DISTINCT FROM i.club_id OR b.amount IS DISTINCT FROM m.amount)) THEN
 RETURN jsonb_build_object('ok',false,'error','bank_receipt_requires_review');END IF;
 SELECT coalesce(sum(m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)),0)
 INTO available FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2'
 AND m.method='bank' AND m.direction='in';
 IF available<=0 OR available>9007199254740991 THEN RETURN jsonb_build_object('ok',false,'error','no_unallocated_bank_funds');END IF;
 INSERT INTO private.v04_bank_return_requests_v1(id,intent_id,club_id,request_id,action,amount,reason,requested_by)
 VALUES(new_id,i.id,i.club_id,p_request_id,p_action,available,btrim(p_reason),actor);
 INSERT INTO private.v04_bank_return_sources_v1(request_id,source_movement_id,bank_transaction_id,verified_at,amount)
 SELECT new_id,m.id,m.bank_transaction_id,b.api_verified_at,
  m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
 FROM public.cashier_buyin_movements m JOIN public.bank_transactions b ON b.id=m.bank_transaction_id
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='bank' AND m.direction='in'
 AND m.amount>coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0);
 IF NOT has_commit THEN UPDATE private.v04_intents_v1 SET status='needs_review' WHERE id=i.id;END IF;
 RETURN private.v04_bank_return_review_receipt_v1(i.id)||jsonb_build_object('replayed',false);
END $$;
REVOKE ALL ON FUNCTION private.v04_bank_return_review_check_v1(),private.v04_bank_return_review_receipt_v1(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_request_unallocated_bank_return_v2(uuid,uuid,text,text),public.cashier_get_unallocated_bank_return_v2(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_request_unallocated_bank_return_v2(uuid,uuid,text,text),public.cashier_get_unallocated_bank_return_v2(uuid)
 TO authenticated;
COMMIT;
