-- Supersedes unshipped 20261221014459. Select this file alone, never both.
-- Keep the validated parent CHECK for deposits, returns and every legacy purpose.
-- CRITICAL pending alternative for the V04 allocation parent only.
-- Do not combine with 502 or the standalone prize drawer migration.
-- Requires the multiday consumer contract and neither movement extension.
-- A failed guard rolls back both extensions. No historical money is rewritten.
-- ROLLBACK after activation: suspend intake and cash prize payments, disable
-- manual receipts server-side and repair forward. Retain all receipts and fences.
-- Prize outflow trigger becomes active on commit even when manual receipts are off.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
LOCK TABLE public.cashier_buyin_movements IN ACCESS EXCLUSIVE MODE;
DO $initial$
BEGIN
 IF EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.cashier_tour_settings'::regclass
            AND attname='manual_bank_receipts_enabled' AND NOT attisdropped)
 OR to_regprocedure('private.cashier_record_prize_drawer_outflow_v1()') IS NOT NULL
 THEN RAISE EXCEPTION 'v04_bank_prize_partial_install'; END IF;
END $initial$;
DO $guard$
BEGIN
 IF to_regclass('private.v04_commits_v1') IS NULL OR to_regclass('floor_private.cashier_manual_bank_receipts_v1') IS NOT NULL
 OR to_regclass('floor_private.cashier_manual_bank_intents_v1') IS NOT NULL
 OR EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.cashier_buyin_movements'::regclass AND attname IN ('manual_bank_receipt_id','prize_payment_id') AND NOT attisdropped)
 THEN RAISE EXCEPTION 'unexpected_manual_bank_v04_catalog'; END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_record_verified_bank_v1(uuid,boolean)'::regprocedure),chr(13),''))
   IS DISTINCT FROM 'fc30f66519e45823ef05eff4e5cf8a96'
 OR md5(replace(pg_get_functiondef('public.manual_confirm_bank_transaction(uuid,uuid,text)'::regprocedure),chr(13),''))
   IS DISTINCT FROM 'edae8e758817d77e35a5f15f3b861417'
 OR md5(replace(pg_get_functiondef('public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure),chr(13),''))
   IS DISTINCT FROM '8a7cee7b85b19d0017dcc81cee0db004'
 OR md5(replace(pg_get_functiondef('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure),chr(13),''))
   IS DISTINCT FROM '75d9ce9416db3fc5353ecce56e4f3db0'
 OR (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
   WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape')
   IS DISTINCT FROM '39c10fb815e7409423942a8146afd405' THEN
  RAISE EXCEPTION 'manual_bank371_dependency_drift';
 END IF;
 IF has_function_privilege('authenticated','public.cashier_record_verified_bank_v1(uuid,boolean)','EXECUTE')
 OR has_function_privilege('anon','public.manual_confirm_bank_transaction(uuid,uuid,text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.manual_confirm_bank_transaction(uuid,uuid,text)','EXECUTE')
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='floor_private' AND nspowner<>'postgres'::regrole)
 OR has_schema_privilege('authenticated','floor_private','CREATE')
 OR has_schema_privilege('anon','floor_private','CREATE') THEN
  RAISE EXCEPTION 'manual_bank371_privilege_drift';
 END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid IN(
  'public.cashier_record_verified_bank_v1(uuid,boolean)'::regprocedure,
  'public.manual_confirm_bank_transaction(uuid,uuid,text)'::regprocedure,
  'public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure,
  'public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure)AND(p.proowner<>'postgres'::regrole
  OR p.proacl::text IS DISTINCT FROM CASE WHEN p.proname IN('manual_confirm_bank_transaction','cashier_record_cash_buyin_v1')
  THEN '{postgres=X/postgres,authenticated=X/postgres}' ELSE '{postgres=X/postgres,service_role=X/postgres}' END))
 THEN RAISE EXCEPTION 'manual_bank371_function_owner_acl_drift';END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS floor_private.cashier_manual_bank_receipts_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid NOT NULL REFERENCES public.clubs(id),
 tournament_id uuid NOT NULL REFERENCES public.tournaments(id),
 registration_id uuid NOT NULL REFERENCES public.tournament_registrations(id),
 bank_account_id uuid NOT NULL REFERENCES public.platform_bank_accounts(id),account_number text NOT NULL,
 bank_reference text NOT NULL CHECK(bank_reference~'^[A-Z0-9][A-Z0-9._/-]{3,119}$'),
 amount bigint NOT NULL CHECK(amount>0 AND amount<=9007199254740991),actor_id uuid NOT NULL,
 request_id uuid NOT NULL,note text CHECK(length(note)<=500),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 bank_transaction_id uuid UNIQUE REFERENCES public.bank_transactions(id),reconciled_by uuid,reconciled_at timestamptz,
 UNIQUE(actor_id,request_id),UNIQUE(account_number,bank_reference),UNIQUE(id,club_id,tournament_id,registration_id,actor_id,amount),
 CHECK((bank_transaction_id IS NULL AND reconciled_by IS NULL AND reconciled_at IS NULL)
 OR(bank_transaction_id IS NOT NULL AND reconciled_by IS NOT NULL AND reconciled_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS cashier_manual_bank_pending_registration_v1
 ON floor_private.cashier_manual_bank_receipts_v1(registration_id,account_number) WHERE bank_transaction_id IS NULL;
CREATE INDEX IF NOT EXISTS cashier_manual_bank_club_history_v1
 ON floor_private.cashier_manual_bank_receipts_v1(club_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS cashier_manual_bank_pending_club_v1
 ON floor_private.cashier_manual_bank_receipts_v1(club_id) INCLUDE(amount) WHERE bank_transaction_id IS NULL;
CREATE TABLE IF NOT EXISTS floor_private.cashier_manual_bank_intents_v1(
 actor_id uuid NOT NULL,request_id uuid NOT NULL,club_id uuid NOT NULL,payload jsonb NOT NULL,
 status text NOT NULL CHECK(status IN('recorded','rejected','cancelled')),result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE floor_private.cashier_manual_bank_receipts_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.cashier_manual_bank_intents_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.cashier_manual_bank_receipts_v1,floor_private.cashier_manual_bank_intents_v1
 FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION floor_private.guard_manual_bank_receipt_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'manual_bank_receipt_is_immutable';END IF;
 IF(to_jsonb(NEW)-ARRAY['bank_transaction_id','reconciled_by','reconciled_at'])
  IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['bank_transaction_id','reconciled_by','reconciled_at'])
 OR(OLD.bank_transaction_id IS NOT NULL AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD))
 THEN RAISE EXCEPTION 'manual_bank_receipt_is_immutable';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cashier_manual_bank_receipt_immutable_v1 BEFORE UPDATE OR DELETE
 ON floor_private.cashier_manual_bank_receipts_v1 FOR EACH ROW EXECUTE FUNCTION floor_private.guard_manual_bank_receipt_v1();

ALTER TABLE public.cashier_buyin_movements ADD COLUMN IF NOT EXISTS manual_bank_receipt_id uuid;
DO $shape$
DECLARE original text;
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO original FROM pg_constraint
 WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape';
 ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_movement_shape;
 EXECUTE format('ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape CHECK
 ((%s AND manual_bank_receipt_id IS NULL) OR (manual_bank_receipt_id IS NOT NULL AND purpose=''buyin''
 AND direction=''in'' AND method=''bank'' AND registration_id IS NOT NULL AND tournament_id IS NOT NULL
 AND refund_id IS NULL AND shift_id IS NULL AND bank_transaction_id IS NULL
 AND v04_intent_id IS NULL))',original);
 ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_manual_bank_source_v1
 FOREIGN KEY(manual_bank_receipt_id,club_id,tournament_id,registration_id,actor_id,amount)
 REFERENCES floor_private.cashier_manual_bank_receipts_v1(id,club_id,tournament_id,registration_id,actor_id,amount);
END $shape$;
CREATE UNIQUE INDEX IF NOT EXISTS cashier_manual_bank_one_movement_v1
 ON public.cashier_buyin_movements(manual_bank_receipt_id) WHERE manual_bank_receipt_id IS NOT NULL;
ALTER TABLE public.cashier_tour_settings ADD COLUMN IF NOT EXISTS manual_bank_receipts_enabled boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION floor_private.guard_manual_bank_setting_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF ((TG_OP='INSERT' AND NEW.manual_bank_receipts_enabled)
 OR(TG_OP='UPDATE' AND NEW.manual_bank_receipts_enabled IS DISTINCT FROM OLD.manual_bank_receipts_enabled))
 AND current_user<>'postgres' AND NOT pg_has_role(current_user,'service_role','USAGE') THEN
  RAISE EXCEPTION 'manual_bank_activation_requires_controlled_release' USING ERRCODE='42501';
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER cashier_manual_bank_setting_guard_v1 BEFORE INSERT OR UPDATE ON public.cashier_tour_settings
 FOR EACH ROW EXECUTE FUNCTION floor_private.guard_manual_bank_setting_v1();

CREATE OR REPLACE FUNCTION floor_private.cashier_manual_bank_token_v1(p_manual uuid,p_bank uuid) RETURNS text
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT md5(jsonb_build_array(r.id,r.club_id,r.registration_id,r.account_number,r.bank_reference,r.amount,
  b.id,b.amount,b.account_number,b.txn_ref,b.provider_txn_id,b.api_verified_at,b.status)::text)
 FROM floor_private.cashier_manual_bank_receipts_v1 r
 JOIN public.tournament_registrations tr ON tr.id=r.registration_id AND tr.club_id=r.club_id AND tr.tournament_id=r.tournament_id
 JOIN public.bank_transactions b ON b.id=p_bank
 WHERE r.id=p_manual AND r.bank_transaction_id IS NULL AND b.status='unmatched'
 AND b.provider='sepay' AND b.transfer_type='in' AND b.api_verified_at IS NOT NULL
 AND b.amount=r.amount AND b.account_number=r.account_number
 AND (upper(regexp_replace(coalesce(b.txn_ref,''),'\s+','','g'))=r.bank_reference
  OR upper(regexp_replace(b.provider_txn_id,'\s+','','g'))=r.bank_reference)
 AND(b.club_id IS NULL OR b.club_id=r.club_id)
 AND upper(public.sepay_parse_reference_code(coalesce(b.content,'')||' '||coalesce(b.txn_ref,'')))=upper(tr.reference_code)
 AND(SELECT count(*) FROM public.tournament_registrations x WHERE upper(x.reference_code)=upper(tr.reference_code))=1
 AND EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.club_id=r.club_id AND a.account_number=r.account_number AND a.is_active)
 AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.account_number=r.account_number AND a.is_active
  AND a.club_id IS NOT NULL AND a.club_id<>r.club_id)
 AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m WHERE m.bank_transaction_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM public.payment_settlements s WHERE s.bank_transaction_id=b.id AND s.outcome IN('manual_confirmed','auto_confirmed'))
$$;

CREATE OR REPLACE FUNCTION floor_private.record_cashier_manual_bank_v1(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=(p->>'actor_id')::uuid;club uuid:=(p->>'club_id')::uuid;
 reg public.tournament_registrations%ROWTYPE;tour public.tournaments%ROWTYPE;account public.platform_bank_accounts%ROWTYPE;
 amount bigint:=(p->>'amount')::bigint;paid bigint;manual uuid;movement uuid;seat jsonb;
 original floor_private.cashier_manual_bank_receipts_v1%ROWTYPE;original_result jsonb;account_number_before text;
BEGIN
 SELECT * INTO account FROM public.platform_bank_accounts WHERE id=(p->>'bank_account_id')::uuid;
 IF NOT FOUND OR account.club_id IS DISTINCT FROM club OR account.is_active IS NOT TRUE
 THEN RETURN jsonb_build_object('ok',false,'error','bank_account_not_available');END IF;
 account_number_before:=account.account_number;
 PERFORM pg_advisory_xact_lock(hashtextextended('manual-bank-reference:'||account.account_number||':'||(p->>'bank_reference'),0));
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 SELECT * INTO reg FROM public.tournament_registrations WHERE id=(p->>'registration_id')::uuid FOR UPDATE;
 IF NOT FOUND OR reg.club_id IS DISTINCT FROM club OR reg.tournament_id IS DISTINCT FROM(p->>'tournament_id')::uuid
 OR NOT public.is_club_cashier(actor,club) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 SELECT * INTO tour FROM public.tournaments WHERE id=reg.tournament_id FOR UPDATE;
 IF NOT FOUND OR tour.club_id IS DISTINCT FROM club THEN RETURN jsonb_build_object('ok',false,'error','registration_club_mismatch');END IF;
 SELECT * INTO account FROM public.platform_bank_accounts WHERE id=(p->>'bank_account_id')::uuid FOR SHARE;
 IF NOT FOUND OR account.club_id IS DISTINCT FROM club OR account.is_active IS NOT TRUE
 OR account.account_number IS DISTINCT FROM account_number_before
 OR EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.account_number=account.account_number AND a.is_active
  AND a.club_id IS NOT NULL AND a.club_id<>club)
 THEN RETURN jsonb_build_object('ok',false,'error','bank_account_not_available');END IF;
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 SELECT * INTO original FROM floor_private.cashier_manual_bank_receipts_v1
 WHERE account_number=account.account_number AND bank_reference=p->>'bank_reference';
 IF FOUND THEN
  IF original.club_id IS DISTINCT FROM club OR original.registration_id IS DISTINCT FROM reg.id
   OR original.tournament_id IS DISTINCT FROM reg.tournament_id OR original.amount IS DISTINCT FROM amount
  THEN RETURN jsonb_build_object('ok',false,'error','bank_reference_already_recorded');END IF;
  SELECT i.result INTO original_result FROM floor_private.cashier_manual_bank_intents_v1 i
  JOIN public.cashier_buyin_movements m ON m.manual_bank_receipt_id=original.id
   AND m.id=(i.result->>'movement_id')::uuid
  WHERE i.actor_id=original.actor_id AND i.request_id=original.request_id AND i.status='recorded';
  IF original_result IS NULL THEN RETURN jsonb_build_object('ok',false,'error','manual_bank_receipt_unverified');END IF;
  RETURN original_result||jsonb_build_object('already_recorded',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.bank_transactions b WHERE b.provider='sepay' AND b.transfer_type='in'
  AND b.account_number=account.account_number AND b.api_verified_at IS NOT NULL
  AND(upper(regexp_replace(coalesce(b.txn_ref,''),'\s+','','g'))=p->>'bank_reference'
   OR upper(regexp_replace(b.provider_txn_id,'\s+','','g'))=p->>'bank_reference'))
 THEN RETURN jsonb_build_object('ok',false,'error','bank_event_already_available');END IF;
 IF NOT EXISTS(SELECT 1 FROM public.cashier_tour_settings WHERE club_id=club AND enabled AND manual_bank_receipts_enabled)
 THEN RETURN jsonb_build_object('ok',false,'error','manual_bank_disabled');END IF;
 IF NOT public.cashier_tour_active_v1(club) THEN RETURN jsonb_build_object('ok',false,'error','cashier_tour_disabled');END IF;
 IF reg.price_snapshot->>'funding_protocol'='v04_allocations_v1'
 OR EXISTS(SELECT FROM private.v04_commits_v1 c WHERE c.registration_id=reg.id)
 THEN RETURN jsonb_build_object('ok',false,'error','allocation_funding_required'); END IF;
 IF reg.status IS DISTINCT FROM 'pending' THEN RETURN jsonb_build_object('ok',false,'error','registration_not_pending');END IF;
 IF reg.price_snapshot IS NULL OR(reg.price_snapshot->>'total_pay')::bigint IS DISTINCT FROM reg.total_pay
 THEN RETURN jsonb_build_object('ok',false,'error','unverified_registration_price');END IF;
 IF tour.status IN('completed','cancelled') OR public.is_tournament_registration_closed(tour.id)
 THEN RETURN jsonb_build_object('ok',false,'error','registration_closed');END IF;
 IF EXISTS(SELECT 1 FROM public.payment_settlements s WHERE s.tournament_registration_id=reg.id AND s.outcome IN('manual_confirmed','auto_confirmed')
  AND NOT EXISTS(SELECT 1 FROM floor_private.cashier_manual_bank_receipts_v1 declared
   WHERE declared.bank_transaction_id=s.bank_transaction_id AND declared.registration_id=s.tournament_registration_id
   AND declared.club_id=s.club_id AND declared.amount=s.amount))
 THEN RETURN jsonb_build_object('ok',false,'error','legacy_payment_requires_review');END IF;
 SELECT coalesce(sum(m.applied_amount),0) INTO paid FROM public.cashier_buyin_movements m
 WHERE m.registration_id=reg.id AND m.purpose='buyin' AND m.direction='in';
 IF amount>reg.total_pay-paid THEN RETURN jsonb_build_object('ok',false,'error','amount_exceeds_remaining','remaining',reg.total_pay-paid);END IF;
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 INSERT INTO floor_private.cashier_manual_bank_receipts_v1(club_id,tournament_id,registration_id,bank_account_id,account_number,bank_reference,amount,actor_id,request_id,note)
 VALUES(club,tour.id,reg.id,account.id,account.account_number,p->>'bank_reference',amount,actor,(p->>'request_id')::uuid,p->>'note')RETURNING id INTO manual;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,manual_bank_receipt_id)
 VALUES(club,tour.id,reg.id,'in','bank','buyin',amount,amount,actor,'manual-bank:'||(p->>'request_id'),manual)RETURNING id INTO movement;
 IF paid+amount>=reg.total_pay THEN
  UPDATE public.tournament_registrations SET cashier_paid_at=coalesce(cashier_paid_at,clock_timestamp()) WHERE id=reg.id;
  BEGIN seat:=public.cashier_try_seat_paid_v1(reg.id,actor);
  EXCEPTION WHEN OTHERS THEN
   UPDATE public.tournament_registrations SET cashier_seating_error='seating_exception' WHERE id=reg.id;
   seat:=jsonb_build_object('ok',false,'seating_state','needs_review','error','seating_exception');
  END;
 END IF;
 RETURN jsonb_build_object('ok',true,'manual_receipt_id',manual,'movement_id',movement,'amount',amount,
 'payment_state',CASE WHEN paid+amount>=reg.total_pay THEN 'paid' ELSE 'partial' END,
 'received',paid+amount,'remaining',reg.total_pay-paid-amount,'reconciliation_state','pending','seating',seat);
END $$;

CREATE OR REPLACE FUNCTION floor_private.reconcile_cashier_manual_bank_v1(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=(p->>'actor_id')::uuid;club uuid:=(p->>'club_id')::uuid;
 manual floor_private.cashier_manual_bank_receipts_v1%ROWTYPE;bank public.bank_transactions%ROWTYPE;
 reg public.tournament_registrations%ROWTYPE;token text;
BEGIN
 SELECT * INTO manual FROM floor_private.cashier_manual_bank_receipts_v1 WHERE id=(p->>'manual_receipt_id')::uuid AND club_id=club;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','manual_receipt_not_available');END IF;
 SELECT * INTO bank FROM public.bank_transactions WHERE id=(p->>'bank_transaction_id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','bank_not_available');END IF;
 IF EXISTS(SELECT FROM public.cashier_buyin_movements m WHERE m.bank_transaction_id=bank.id)
 THEN RETURN jsonb_build_object('ok',false,'error','bank_already_applied'); END IF;
 SELECT * INTO reg FROM public.tournament_registrations WHERE id=manual.registration_id FOR UPDATE;
 SELECT * INTO manual FROM floor_private.cashier_manual_bank_receipts_v1 WHERE id=manual.id FOR UPDATE;
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 IF manual.bank_transaction_id=bank.id THEN
  RETURN jsonb_build_object('ok',true,'manual_receipt_id',manual.id,'bank_transaction_id',bank.id,'amount',manual.amount,'reconciliation_state','reconciled');
 END IF;
 IF manual.bank_transaction_id IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'error','manual_receipt_already_reconciled');END IF;
 token:=floor_private.cashier_manual_bank_token_v1(manual.id,bank.id);
 IF token IS NULL OR token IS DISTINCT FROM p->>'expected_token' THEN RETURN jsonb_build_object('ok',false,'error','bank_match_changed_or_unavailable');END IF;
 INSERT INTO public.payment_settlements(bank_transaction_id,tournament_registration_id,club_id,amount,expected_amount,reference_code,outcome,confirmed_by,reason)
 VALUES(bank.id,reg.id,club,bank.amount,reg.total_pay,reg.reference_code,'manual_confirmed',actor,'Reconciled existing manual bank receipt '||manual.id);
 UPDATE floor_private.cashier_manual_bank_receipts_v1 SET bank_transaction_id=bank.id,reconciled_by=actor,reconciled_at=clock_timestamp() WHERE id=manual.id;
 UPDATE public.bank_transactions SET status='matched',club_id=club,processed_at=clock_timestamp() WHERE id=bank.id;
 RETURN jsonb_build_object('ok',true,'manual_receipt_id',manual.id,'bank_transaction_id',bank.id,'amount',manual.amount,'reconciliation_state','reconciled');
END $$;

CREATE OR REPLACE FUNCTION public.resolve_cashier_manual_bank_intent_v1(p_intent jsonb,p_action text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;request uuid;prior floor_private.cashier_manual_bank_intents_v1%ROWTYPE;
 result jsonb;status text;field text;keys text[];number numeric;
BEGIN
 IF actor IS NULL OR jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR p_intent->'version' IS DISTINCT FROM '1'::jsonb
 OR p_action IS NULL OR p_action NOT IN('record','read','cancel') THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 IF p_intent->>'operation'='record' THEN keys:=ARRAY['version','operation','actor_id','club_id','tournament_id','registration_id','bank_account_id','bank_reference','amount','note','request_id'];
 ELSIF p_intent->>'operation'='reconcile' THEN keys:=ARRAY['version','operation','actor_id','club_id','manual_receipt_id','bank_transaction_id','expected_token','request_id'];
 ELSE RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 IF NOT(p_intent ?& keys) OR(SELECT count(*) FROM jsonb_object_keys(p_intent))<>cardinality(keys)
 THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 FOREACH field IN ARRAY keys LOOP
  IF field IN('actor_id','club_id','tournament_id','registration_id','bank_account_id','manual_receipt_id','bank_transaction_id','request_id')
  AND coalesce(p_intent->>field,'')!~'^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
  THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 END LOOP;
 IF(p_intent->>'actor_id')::uuid<>actor THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 club:=(p_intent->>'club_id')::uuid;request:=(p_intent->>'request_id')::uuid;
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 IF p_intent->>'operation'='record' THEN
  IF jsonb_typeof(p_intent->'amount')<>'number' OR jsonb_typeof(p_intent->'note') NOT IN('null','string')
   OR length(coalesce(p_intent->>'note',''))>500 OR jsonb_typeof(p_intent->'bank_reference')<>'string'
   OR coalesce(p_intent->>'bank_reference','')!~'^[A-Z0-9][A-Z0-9._/-]{3,119}$'
   THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
  number:=(p_intent->>'amount')::numeric;
  IF number<=0 OR number>9007199254740991 OR trunc(number)<>number THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 ELSIF coalesce(p_intent->>'expected_token','')!~'^[a-f0-9]{32}$' THEN RETURN jsonb_build_object('ok',false,'error','invalid_intent');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cashier-manual-bank:'||actor||':'||request,0));
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM floor_private.cashier_manual_bank_intents_v1 WHERE actor_id=actor AND request_id=request;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM p_intent THEN RETURN jsonb_build_object('ok',false,'error','request_payload_conflict');END IF;
  RETURN jsonb_build_object('ok',true,'intent',p_intent,'status',prior.status,'result',prior.result);
 END IF;
 IF p_action='read' THEN RETURN jsonb_build_object('ok',true,'intent',p_intent,'status','unknown');END IF;
 IF p_action='cancel' THEN result:=jsonb_build_object('ok',false,'error','manual_bank_intent_cancelled');status:='cancelled';
 ELSE
  result:=CASE WHEN p_intent->>'operation'='record' THEN floor_private.record_cashier_manual_bank_v1(p_intent)
   ELSE floor_private.reconcile_cashier_manual_bank_v1(p_intent) END;
  status:=CASE WHEN result->>'ok'='true' THEN 'recorded' ELSE 'rejected' END;
 END IF;
 IF NOT public.is_club_cashier(actor,club) THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 IF p_action='record' AND p_intent->>'operation'='record' AND result->>'ok'='true'
 AND coalesce((result->>'already_recorded')::boolean,false)=false
 AND NOT EXISTS(SELECT 1 FROM public.cashier_tour_settings WHERE club_id=club AND enabled AND manual_bank_receipts_enabled)
 THEN RAISE EXCEPTION 'manual_bank_disabled' USING ERRCODE='42501';END IF;
 INSERT INTO floor_private.cashier_manual_bank_intents_v1(actor_id,request_id,club_id,payload,status,result)
 VALUES(actor,request,club,p_intent,status,result);
 RETURN jsonb_build_object('ok',true,'intent',p_intent,'status',status,'result',result);
END $$;

CREATE OR REPLACE FUNCTION public.get_cashier_manual_bank_workspace_v1(p_club_id uuid,p_bank_transaction_id uuid DEFAULT NULL,p_registration_id uuid DEFAULT NULL) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();cashier boolean;accounts jsonb;receipts jsonb;matches jsonb;bank jsonb;pending_count bigint;pending_amount numeric;
BEGIN
 cashier:=coalesce(actor IS NOT NULL AND p_club_id IS NOT NULL AND public.is_club_cashier(actor,p_club_id),false);
 IF actor IS NULL OR NOT(cashier OR EXISTS(SELECT 1 FROM public.club_accountants WHERE club_id=p_club_id AND user_id=actor))
 THEN RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501';END IF;
 IF p_registration_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tournament_registrations WHERE id=p_registration_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'registration_not_available' USING ERRCODE='42501';END IF;
 SELECT count(*),coalesce(sum(amount),0) INTO pending_count,pending_amount
 FROM floor_private.cashier_manual_bank_receipts_v1 WHERE club_id=p_club_id AND bank_transaction_id IS NULL;
 IF p_bank_transaction_id IS NOT NULL THEN
  SELECT jsonb_build_object('id',b.id,'club_id',p_club_id,'amount',b.amount,'account_number',b.account_number,'status',b.status,'api_verified_at',b.api_verified_at,'txn_ref',b.txn_ref,'provider_txn_id',b.provider_txn_id,
   'reference_code',public.sepay_parse_reference_code(coalesce(b.content,'')||' '||coalesce(b.txn_ref,''))) INTO bank
  FROM public.bank_transactions b WHERE b.id=p_bank_transaction_id AND b.provider='sepay' AND b.transfer_type='in'
   AND b.api_verified_at IS NOT NULL AND(b.club_id IS NULL OR b.club_id=p_club_id)
   AND EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.club_id=p_club_id AND a.account_number=b.account_number AND a.is_active)
   AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts a WHERE a.account_number=b.account_number AND a.is_active AND a.club_id IS NOT NULL AND a.club_id<>p_club_id);
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'club_id',a.club_id,'label',a.bank_name,'account_number',a.account_number)ORDER BY a.id),'[]') INTO accounts
 FROM public.platform_bank_accounts a WHERE a.club_id=p_club_id AND a.is_active
 AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts x WHERE x.account_number=a.account_number AND x.is_active AND x.club_id IS NOT NULL AND x.club_id<>p_club_id);
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO receipts FROM(
  SELECT r.id,r.club_id,r.tournament_id,r.registration_id,r.bank_account_id,r.account_number,r.bank_reference,r.amount,r.note,r.created_at,r.bank_transaction_id,
   tr.reference_code,t.name AS tournament_name,
   CASE WHEN r.bank_transaction_id IS NULL THEN 'pending' ELSE 'reconciled' END AS reconciliation_state
  FROM floor_private.cashier_manual_bank_receipts_v1 r
  LEFT JOIN public.tournament_registrations tr ON tr.id=r.registration_id AND tr.club_id=r.club_id AND tr.tournament_id=r.tournament_id
  LEFT JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
  WHERE r.club_id=p_club_id AND(p_registration_id IS NULL OR r.registration_id=p_registration_id)
   AND(p_bank_transaction_id IS NULL OR r.bank_transaction_id=p_bank_transaction_id
   OR(bank->>'reference_code' IS NOT NULL AND upper(tr.reference_code)=upper(bank->>'reference_code')))
  ORDER BY r.created_at DESC,r.id LIMIT 200)x;
 SELECT coalesce(jsonb_agg(jsonb_build_object('manual_receipt_id',r.id,'expected_token',t.token)ORDER BY r.id),'[]') INTO matches
 FROM floor_private.cashier_manual_bank_receipts_v1 r
 CROSS JOIN LATERAL(SELECT floor_private.cashier_manual_bank_token_v1(r.id,p_bank_transaction_id) AS token)t
 WHERE r.club_id=p_club_id AND bank IS NOT NULL AND t.token IS NOT NULL
 AND r.id::text IN(SELECT e.item->>'id' FROM jsonb_array_elements(receipts)e(item));
 RETURN jsonb_build_object('version',1,'club_id',p_club_id,'registration_id',p_registration_id,'as_of',statement_timestamp(),'pending_count',pending_count,'pending_amount',pending_amount,
  'can_record',cashier AND EXISTS(SELECT 1 FROM public.cashier_tour_settings
  WHERE club_id=p_club_id AND enabled AND manual_bank_receipts_enabled),'can_reconcile',cashier,
  'accounts',accounts,'receipts',receipts,'bank',bank,'matches',matches);
END $$;

-- Patch exact existing validators; preserve their original ACL and all branches.
DO $patch$
DECLARE definition text;anchor text;
BEGIN
 definition:=pg_get_functiondef('public.cashier_record_verified_bank_v1(uuid,boolean)'::regprocedure);
 anchor:='  IF v_reg.club_id IS DISTINCT FROM v_club OR v_reg.status NOT IN (''pending'',''confirmed'') THEN';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'manual_bank_worker_anchor_drift';END IF;
 EXECUTE replace(definition,anchor,$worker$
  -- manual_bank371: a bank event verifies an existing declared receipt.
  IF v_reg.club_id=v_club AND EXISTS(SELECT 1 FROM floor_private.cashier_manual_bank_receipts_v1 m
   WHERE m.registration_id=v_reg.id AND m.club_id=v_club AND m.bank_transaction_id IS NULL) THEN
   RETURN jsonb_build_object('handled',true,'outcome','manual_receipt_requires_reconciliation','registration_id',v_reg.id);
  END IF;
$worker$||anchor);
 definition:=pg_get_functiondef('public.manual_confirm_bank_transaction(uuid,uuid,text)'::regprocedure);
 anchor:='  IF v_reg.price_snapshot IS NOT NULL THEN';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'manual_bank_confirm_anchor_drift';END IF;
 EXECUTE replace(definition,anchor,$manual$
  -- manual_bank371: linking is a separate operation, never another payment.
  IF EXISTS(SELECT 1 FROM floor_private.cashier_manual_bank_receipts_v1 m
   WHERE m.registration_id=v_reg.id AND m.bank_transaction_id IS NULL) THEN
   RETURN jsonb_build_object('ok',false,'error','manual_receipt_requires_reconciliation');
  END IF;
$manual$||anchor);
 definition:=pg_get_functiondef('public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure);
 anchor:='cm.method=''cash''';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>2 THEN RAISE EXCEPTION 'manual_bank_retry_anchor_drift';END IF;
 EXECUTE replace(definition,anchor,$retry$(cm.method='cash' OR(cm.method='bank' AND cm.manual_bank_receipt_id IS NOT NULL AND EXISTS(
  SELECT 1 FROM floor_private.cashier_manual_bank_receipts_v1 declared
  WHERE declared.id=cm.manual_bank_receipt_id AND declared.registration_id=cm.registration_id
  AND declared.club_id=cm.club_id AND declared.actor_id=cm.actor_id AND declared.amount=cm.amount))
 OR (cm.method='bank' AND EXISTS(
 SELECT 1 FROM public.payment_settlements manual
 WHERE manual.bank_transaction_id=cm.bank_transaction_id
 AND manual.tournament_registration_id=cm.registration_id
 AND manual.club_id=cm.club_id AND manual.confirmed_by=cm.actor_id
 AND manual.outcome='manual_confirmed')))$retry$);
 definition:=pg_get_functiondef('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure);
 anchor:='ps.outcome IN (''auto_confirmed'',''manual_confirmed''))';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'manual_bank_cash_legacy_anchor_drift';END IF;
 EXECUTE replace(definition,anchor,$cash$ps.outcome IN ('auto_confirmed','manual_confirmed')
  AND NOT EXISTS(SELECT 1 FROM floor_private.cashier_manual_bank_receipts_v1 declared
   WHERE declared.bank_transaction_id=ps.bank_transaction_id AND declared.registration_id=ps.tournament_registration_id
   AND declared.club_id=ps.club_id AND declared.amount=ps.amount))$cash$);
END $patch$;
REVOKE ALL ON FUNCTION floor_private.guard_manual_bank_setting_v1(),floor_private.guard_manual_bank_receipt_v1(),floor_private.cashier_manual_bank_token_v1(uuid,uuid),
 floor_private.record_cashier_manual_bank_v1(jsonb),floor_private.reconcile_cashier_manual_bank_v1(jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.resolve_cashier_manual_bank_intent_v1(jsonb,text),public.get_cashier_manual_bank_workspace_v1(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_cashier_manual_bank_intent_v1(jsonb,text),public.get_cashier_manual_bank_workspace_v1(uuid,uuid,uuid) TO authenticated;

-- Install the prize drawer only after verifying the intermediate receipt shape.
DO $sources$
BEGIN
 IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape' AND convalidated) IS DISTINCT FROM 'f7ae3d16ba5cf821565463606ac86133'
 OR (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check' AND convalidated) IS DISTINCT FROM '2b7ed699bd02d742c843ca4eb62ed089'
 THEN RAISE EXCEPTION 'v04_bank_prize_shape_drift'; END IF;
END $sources$;
ALTER TABLE public.cashier_buyin_movements
  ADD COLUMN prize_payment_id uuid REFERENCES public.tournament_prize_payments(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX cashier_movement_prize_payment_unique
  ON public.cashier_buyin_movements(prize_payment_id) WHERE prize_payment_id IS NOT NULL;

-- Wrap the captured legacy shape, keeping its checks on all existing movement kinds.
DO $migration$
DECLARE previous_shape text; previous_purpose text;
BEGIN
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_purpose FROM pg_constraint
  WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check' AND contype='c' AND convalidated;
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_shape
  FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass
    AND conname='cashier_movement_shape' AND contype='c' AND convalidated;
  ALTER TABLE public.cashier_buyin_movements
    DROP CONSTRAINT cashier_buyin_movements_purpose_check,
    DROP CONSTRAINT cashier_movement_shape;
  EXECUTE format('ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_buyin_movements_purpose_check CHECK ((%s) OR purpose=''prize_payout'')',previous_purpose);
  EXECUTE format($ddl$
    ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape
    CHECK (
      (purpose <> 'prize_payout' AND prize_payment_id IS NULL AND (%s))
      OR (purpose='prize_payout' AND prize_payment_id IS NOT NULL AND manual_bank_receipt_id IS NULL AND v04_intent_id IS NULL AND tournament_id IS NOT NULL
        AND method='cash' AND direction='out' AND shift_id IS NOT NULL AND registration_id IS NULL
        AND refund_id IS NULL AND bank_transaction_id IS NULL AND applied_amount=amount)
    )$ddl$,previous_shape);
END $migration$;

-- Preserve the post-finalization funding fence. Its only new accepted movement
-- is a debit derived from the verified prize payment of this transaction.
DO $migration$
DECLARE
  target regprocedure:='private.multi_day_payout_source_fence_v1()'::regprocedure;
  definition text:=replace(pg_get_functiondef(target),chr(13),'');
  anchor text:=$old$ ELSIF TG_TABLE_NAME='cashier_buyin_movements' THEN$old$;
BEGIN
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=target)
      IS DISTINCT FROM '442f372d4edb76d720a21cbcd000266d'
    OR length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'cashier_prize_drawer_source_fence_drift';
  END IF;
  EXECUTE replace(definition,anchor,anchor||$new$
   IF NEW.purpose='prize_payout' AND EXISTS(
     SELECT 1 FROM public.tournament_prize_payments p
     JOIN public.cashier_till_shifts s ON s.id=NEW.shift_id AND s.club_id=p.club_id AND s.closed_at IS NULL
     WHERE p.id=NEW.prize_payment_id AND p.club_id=NEW.club_id AND p.tournament_id=NEW.tournament_id
       AND p.paid_by=NEW.actor_id AND p.prize_amount=NEW.amount AND p.method='cash' AND p.status='paid'
       AND private.is_verified_multi_day_payment_v1(p)
   ) THEN RETURN NEW; END IF;$new$);
END $migration$;

CREATE FUNCTION private.cashier_record_prize_drawer_outflow_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid:=auth.uid();
  shift public.cashier_till_shifts%ROWTYPE;
  available numeric;
BEGIN
  IF actor IS NULL OR NEW.paid_by IS DISTINCT FROM actor
     OR NOT public.is_club_cashier(actor,NEW.club_id)
     OR (NEW.multi_day_participation_id IS NOT NULL AND NOT private.is_verified_multi_day_payment_v1(NEW)) THEN
    RAISE EXCEPTION 'cash_prize_drawer_actor_or_payment_invalid' USING ERRCODE='42501';
  END IF;
  -- The payout writer already holds a tournament or event lock. A buy-in or refund can
  -- hold this shift while waiting for those locks; never wait back on it.
  BEGIN
    SELECT * INTO shift FROM public.cashier_till_shifts
      WHERE club_id=NEW.club_id AND closed_at IS NULL FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'cash_prize_drawer_busy' USING ERRCODE='55P03';
  END;
  IF shift.id IS NULL THEN
    RAISE EXCEPTION 'cash_prize_requires_open_shift' USING ERRCODE='23514';
  END IF;
  SELECT shift.opening_cash+coalesce(sum(CASE m.direction WHEN 'in' THEN m.amount ELSE -m.amount END),0)
    INTO available FROM public.cashier_buyin_movements m
    WHERE m.shift_id=shift.id AND m.method='cash';
  IF NEW.prize_amount<>trunc(NEW.prize_amount) OR NEW.prize_amount<=0 OR NEW.prize_amount>available THEN
    RAISE EXCEPTION 'cash_prize_drawer_amount_unavailable' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.cashier_buyin_movements
    (club_id,tournament_id,shift_id,prize_payment_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
  VALUES
    (NEW.club_id,NEW.tournament_id,shift.id,NEW.id,'out','cash','prize_payout',NEW.prize_amount,NEW.prize_amount,actor,'prize:'||NEW.id::text);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.cashier_record_prize_drawer_outflow_v1() FROM PUBLIC,anon,authenticated,service_role;

CREATE TRIGGER cashier_prize_drawer_outflow
AFTER INSERT ON public.tournament_prize_payments
FOR EACH ROW WHEN (NEW.method='cash' AND NEW.status='paid')
EXECUTE FUNCTION private.cashier_record_prize_drawer_outflow_v1();

-- Keep the existing refund field and add a separate, authoritative prize debit.
-- The shift close already sums cash ledger movements by shift.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  cash_anchor text:=$old$'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),$old$;
  prize_line text:=$new$
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),$new$;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.cashier_shift_summary_v1(uuid)'::regprocedure,
    'public.cashier_cashflow_range_v1(uuid,timestamptz,timestamptz)'::regprocedure
  ] LOOP
    definition:=pg_get_functiondef(target);
    IF length(definition)-length(replace(definition,cash_anchor,''))<>length(cash_anchor) THEN
      RAISE EXCEPTION 'cashier_prize_drawer_summary_definition_drift: %',target;
    END IF;
    EXECUTE replace(definition,cash_anchor,cash_anchor||prize_line);
  END LOOP;
END $migration$;
COMMIT;
