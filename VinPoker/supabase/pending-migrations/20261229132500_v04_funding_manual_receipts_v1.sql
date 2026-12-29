-- CRITICAL pending, manual bank, expense, PT and prize parent after receipt capture.
-- Alternative to 20261208020000. Quiesce writers. Never apply both variants.
-- Keep V04 disabled until allocation, readers and recovery are approved.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE public.cashier_buyin_movements IN ACCESS EXCLUSIVE MODE;
DO $parents$
DECLARE item record;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'v04_actor'; END IF;
 FOR item IN SELECT * FROM (VALUES
  ('private.multi_day_payout_source_fence_v1()','813e63bb46882444118574116e636cb0'),
  ('private.multi_day_payout_unverified_v1(uuid)','09d301c7f6f8630e09c493586bfd4107'),
  ('private.satellite_mode_source_guard_v1()','979f15d42be1ef84953277cdd13cbef5'),
  ('private.satellite_registration_pool_row_v1(uuid)','e117d779d3fadcd2216c6bc5e1bfa8ac'),
  ('private.satellite_source_funding_preview_legacy_v2(uuid,uuid,jsonb)','d4951129077db4666e9bae70eb4b32e1'),
  ('private.satellite_source_rules_fixed_v1()','2c77fdd1d64ffa98fd8702e63cc8bf13'),
  ('public.cashier_adjust_shift_v1(uuid,text,bigint,text,uuid)','843431bee8d4b42a96a01000ca11a718'),
  ('public.cashier_cashflow_range_v1(uuid,timestamp with time zone,timestamp with time zone)','a995269b84c40535f59ce098be796737'),
  ('public.cashier_close_shift_v1(uuid,bigint)','2432a36259f97658343a743c3f0e714e'),
  ('public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)','6deaba8f9cf97a6b53ea4a8748be7c6a'),
  ('public.cashier_create_app_registration_v1(uuid,uuid)','39980168a154cbbb2f4e603bbb47c8a3'),
  ('public.cashier_lookup_tour_v1(uuid,uuid,text)','b2468f326e42ea26116a5a372dba7521'),
  ('public.cashier_paid_registration_guard_v1()','8d3e54ad9e74157ca30557c7754d1979'),
  ('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)','8b046658652f7b578f15817a6914a480'),
  ('public.resolve_cashier_cash_buyin_intent_v1(jsonb,text)','0a7010480ec7e1bf5bc1d889757fb412'),
  ('floor_private.cashier_cash_existing_intent_v1(uuid,uuid,uuid,uuid,bigint,uuid)','103e2e059ee3e05f6686248710e41cf4'),
  ('public.cashier_record_verified_bank_v1(uuid,boolean)','9e2317f000c2d676d9c66dd6ea5219ef'),
  ('public.cashier_registration_columns_guard_v1()','3ed6f2376faf506cfff9456f2919144b'),
  ('public.cashier_request_refund_v1(uuid,text)','da7ad1b447fe0fa6b799600c8a589eb0'),
  ('public.cashier_retry_paid_seating_v1(boolean,integer)','ea18aaadc063ebfd9fc9715de35f281f'),
  ('public.cashier_shift_summary_v1(uuid)','436e38d070255a5e05ccc8628522023c'),
  ('public.cashier_tour_issues_v1(uuid,uuid)','e89a33e4cf3358a66502255a33862190'),
  ('public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)','177b8926583317e1a33348954cc27089'),
  ('public.cashier_try_seat_paid_v1(uuid,uuid)','c317ad63daac351d4a54de10b5da23f6'),
  ('public.multi_day_payout_preview_v1(uuid)','c9f4ef527e800314de5380224de84340'),
  ('public.multi_day_record_overlay_v1(uuid,text,bigint,text,text,uuid,uuid,uuid,uuid)','e5ffbefedde5e227c34fcd93f6b9330c'),
  ('public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)','5b37eae653d280f1f36357ecfe34f23f'),
  ('public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)','46757e137b7b71f5e30e6d7901c62c43')
 ) AS expected(signature,digest) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=to_regprocedure(item.signature)
    AND md5(replace(pg_get_functiondef(oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_funding_parent_drift %',item.signature; END IF;
 END LOOP;
END $parents$;
DO $constraints$
DECLARE actual jsonb;
BEGIN
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO actual
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND convalidated;
 IF actual IS DISTINCT FROM $expected${
  "cashier_buyin_movements_amount_check": "9df63ccf21ac06a68877d7847b1a14db",
  "cashier_buyin_movements_check": "1119974a9b5e53e7b11d47f175b5337b",
  "cashier_buyin_movements_direction_check": "cc2f39653bf349dab6cfeb2cacf83a94",
  "cashier_buyin_movements_method_check": "72fac19a3e8221edb1c1213e724fc1f5",
  "cashier_satellite_funding_phase_v1": "c04ff4b1370437e01841a9fa17f6db96",
  "cashier_buyin_movements_pkey": "4c6419b3704337bbfe50f018842a9ad3",
  "cashier_buyin_movements_bank_transaction_id_fkey": "c6aa37a88df1fa1b3ae5fef43e052bb8",
  "cashier_buyin_movements_club_id_fkey": "960608ae0abcec467f9676dd2889ca3d",
  "cashier_buyin_movements_refund_id_fkey": "d2a06dde93886d0c4ce6fad6051533f9",
  "cashier_buyin_movements_registration_id_fkey": "2fc54c9faea60d528f03f1e70092f924",
  "cashier_buyin_movements_shift_id_fkey": "a863a2c2fe6bcda17de2d2d84f2a7985",
  "cashier_buyin_movements_tournament_id_fkey": "c67242c9156e672b9f2766c3484ef647",
  "cashier_buyin_movements_prize_payment_id_fkey": "03df0c43947857abb3b3a5d1f7d85f6f",
  "cashier_buyin_movements_club_expense_cash_receipt_id_fkey": "eb1effdeb7e6176db89aefe4b201ff66",
  "cashier_movement_shape": "7c5c9ced690ca31c726fd04e218a36dc",
  "cashier_buyin_movements_purpose_check": "bd15cacd111b9790cbdb1589f170dd61",
  "cashier_manual_bank_source_v1": "9b7808b4ae4991723e2887847c96ed1b",
  "cashier_expense_source_shape": "2fedd2d6177ee3d64ef905adafc685af",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_movement_contract_drift'; END IF;
END $constraints$;
DO $namespace$ BEGIN
 IF current_user<>'postgres' OR (SELECT nspowner FROM pg_namespace WHERE nspname='private') IS DISTINCT FROM 'postgres'::regrole
 OR to_regclass('private.v04_intents_v1') IS NOT NULL
 OR to_regclass('private.v04_settings_v1') IS NOT NULL
 OR to_regclass('private.v04_quote_acceptance_v1') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.cashier_buyin_movements'::regclass AND attname='v04_intent_id' AND NOT attisdropped)
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE
   (n.nspname='private' AND p.proname LIKE 'v04_%') OR (n.nspname='public' AND p.proname IN
   ('cashier_create_buyin_intent_v2','cashier_get_buyin_intent_v2','cashier_accept_buyin_quote_v2','cashier_record_intent_cash_v2','cashier_record_intent_bank_v2'))) THEN
  RAISE EXCEPTION 'v04_namespace_or_owner_drift';END IF;
END $namespace$;

CREATE TABLE private.v04_settings_v1(club_id uuid PRIMARY KEY REFERENCES public.clubs(id),enabled boolean NOT NULL DEFAULT false);
CREATE TABLE private.v04_intents_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid NOT NULL REFERENCES public.clubs(id),
 tournament_id uuid NOT NULL REFERENCES public.tournaments(id),player_id uuid NOT NULL,request_id uuid NOT NULL,
 reference_code text NOT NULL UNIQUE,quote jsonb NOT NULL,quote_hash text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN('open','funding','committed','needs_review','cancelled')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 UNIQUE(player_id,request_id),CHECK(expires_at>created_at),CHECK(jsonb_typeof(quote)='object')
);
CREATE UNIQUE INDEX v04_one_open_intent_v1 ON private.v04_intents_v1(tournament_id,player_id)
 WHERE status IN('open','funding','needs_review');
CREATE TABLE private.v04_quote_acceptance_v1(
 intent_id uuid PRIMARY KEY REFERENCES private.v04_intents_v1(id),player_id uuid NOT NULL,
 quote_hash text NOT NULL,request_id uuid NOT NULL,accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(player_id,request_id)
);
ALTER TABLE private.v04_settings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_intents_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_quote_acceptance_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_settings_v1,private.v04_intents_v1,private.v04_quote_acceptance_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.v04_immutable_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'v04_accepted_fact_immutable' USING ERRCODE='55000';END $$;
CREATE TRIGGER v04_acceptance_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_quote_acceptance_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE FUNCTION private.v04_quote_immutable_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'v04_quote_immutable' USING ERRCODE='55000';END IF;
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN
  RAISE EXCEPTION 'v04_quote_immutable' USING ERRCODE='55000';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER v04_quote_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_intents_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_quote_immutable_v1();

ALTER TABLE public.cashier_buyin_movements ADD COLUMN v04_intent_id uuid REFERENCES private.v04_intents_v1(id);
DO $extend$
DECLARE shape text; purposes text;
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT shape FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape' AND md5(pg_get_constraintdef(oid))='7c5c9ced690ca31c726fd04e218a36dc';
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT purposes FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_buyin_movements_purpose_check' AND md5(pg_get_constraintdef(oid))='bd15cacd111b9790cbdb1589f170dd61';
 ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_movement_shape, DROP CONSTRAINT cashier_buyin_movements_purpose_check;

 EXECUTE format($p$ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_buyin_movements_purpose_check CHECK ((%s) OR purpose IN ('buyin_deposit_v2'))$p$,purposes);
 EXECUTE format($s$ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape CHECK (
 (v04_intent_id IS NULL AND (%s)) OR
 (dealer_pt_wage_payment_id IS NULL AND club_expense_cash_receipt_id IS NULL AND manual_bank_receipt_id IS NULL AND prize_payment_id IS NULL AND ((purpose='buyin_deposit_v2' AND direction='in' AND v04_intent_id IS NOT NULL AND registration_id IS NULL
  AND refund_id IS NULL AND applied_amount=0 AND ((method='cash' AND shift_id IS NOT NULL AND bank_transaction_id IS NULL)
   OR(method='bank' AND shift_id IS NULL AND bank_transaction_id IS NOT NULL)))
)))$s$,shape);
END $extend$;
CREATE INDEX v04_funding_intent_v1 ON public.cashier_buyin_movements(v04_intent_id) WHERE v04_intent_id IS NOT NULL;

CREATE FUNCTION private.v04_intent_receipt_v1(p_intent_id uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('ok',true,'workflow','v04_funding_v2','intent_id',i.id,'club_id',i.club_id,
  'tournament_id',i.tournament_id,'player_id',i.player_id,'reference_code',i.reference_code,
  'quote',i.quote,'quote_hash',i.quote_hash,'status',i.status,'expires_at',i.expires_at,
  'accepted',EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.quote_hash=i.quote_hash AND a.player_id=i.player_id),
  'received',coalesce((SELECT sum(m.amount) FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in'),0),
  'admission_state','not_committed') FROM private.v04_intents_v1 i WHERE i.id=p_intent_id;
$$;
CREATE FUNCTION public.cashier_get_buyin_intent_v2(p_intent_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;actor uuid:=auth.uid();BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF actor IS NULL OR NOT FOUND OR NOT(i.player_id=actor OR public.is_club_cashier(actor,i.club_id)) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 RETURN private.v04_intent_receipt_v1(i.id);
END $$;
CREATE FUNCTION public.cashier_create_buyin_intent_v2(p_tournament_id uuid,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();t public.tournaments%ROWTYPE;i private.v04_intents_v1%ROWTYPE;enabled boolean;
 maximum bigint;minimum bigint;q jsonb;new_id uuid:=gen_random_uuid();BEGIN
 IF actor IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO t FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
 IF NOT FOUND OR t.club_id IS NULL THEN RETURN jsonb_build_object('ok',false,'error','tournament_not_found');END IF;
 SELECT s.enabled INTO enabled FROM private.v04_settings_v1 s WHERE s.club_id=t.club_id FOR SHARE;
 IF NOT coalesce(enabled,false) OR NOT public.cashier_tour_active_v1(t.club_id) THEN RETURN jsonb_build_object('ok',false,'error','v04_disabled');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE player_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF i.tournament_id<>p_tournament_id THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);
 END IF;
 IF t.status IN('completed','cancelled') OR public.is_tournament_registration_closed(t.id)
 OR(t.start_time IS NOT NULL AND t.start_time<clock_timestamp()-interval '1 hour') THEN
  RETURN jsonb_build_object('ok',false,'error','registration_closed');END IF;
 IF EXISTS(SELECT 1 FROM public.tournament_registrations WHERE tournament_id=t.id AND player_id=actor AND status IN('pending','confirmed')) THEN
  RETURN jsonb_build_object('ok',false,'error','legacy_registration_exists');END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE tournament_id=t.id AND player_id=actor AND status IN('open','funding','needs_review');
 IF FOUND THEN RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);END IF;
 IF t.buy_in IS NULL OR t.buy_in<=0 OR coalesce(t.rake_amount,0)<0 OR coalesce(t.service_fee_amount,0)<0 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_price');END IF;
 maximum:=t.buy_in::bigint+coalesce(t.rake_amount,0)::bigint+coalesce(t.service_fee_amount,0)::bigint;
 minimum:=t.buy_in::bigint+coalesce(t.service_fee_amount,0)::bigint;
 IF maximum>9007199254740991 THEN RETURN jsonb_build_object('ok',false,'error','invalid_price');END IF;
 q:=jsonb_build_object('version','v04-quote-v1','buy_in',t.buy_in,'rake',coalesce(t.rake_amount,0),
  'service_fee',coalesce(t.service_fee_amount,0),'platform_fee',0,'maximum_total',maximum,'discounted_total',minimum);
 INSERT INTO private.v04_intents_v1(id,club_id,tournament_id,player_id,request_id,reference_code,quote,quote_hash,expires_at)
 VALUES(new_id,t.club_id,t.id,actor,p_request_id,'VINQ'||upper(substr(replace(new_id::text,'-',''),1,12)),q,md5(q::text),
  least(clock_timestamp()+interval '24 hours',coalesce(t.start_time+interval '1 hour',clock_timestamp()+interval '24 hours')));
 RETURN private.v04_intent_receipt_v1(new_id)||jsonb_build_object('replayed',false);
END $$;
CREATE FUNCTION public.cashier_accept_buyin_quote_v2(p_intent_id uuid,p_quote_hash text,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;a private.v04_quote_acceptance_v1%ROWTYPE;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF actor IS NULL OR p_request_id IS NULL OR NOT FOUND OR i.player_id<>actor THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF i.quote_hash IS DISTINCT FROM p_quote_hash THEN RETURN jsonb_build_object('ok',false,'error','quote_mismatch');END IF;
 SELECT * INTO a FROM private.v04_quote_acceptance_v1 WHERE intent_id=i.id;
 IF FOUND THEN RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);END IF;
 IF i.expires_at<=clock_timestamp() OR i.status<>'open' THEN RETURN jsonb_build_object('ok',false,'error','quote_unavailable');END IF;
 IF EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 WHERE player_id=actor AND request_id=p_request_id) THEN
  RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
 INSERT INTO private.v04_quote_acceptance_v1(intent_id,player_id,quote_hash,request_id) VALUES(i.id,actor,p_quote_hash,p_request_id);
 RETURN private.v04_intent_receipt_v1(i.id);
END $$;

CREATE FUNCTION private.v04_record_funding_v1(p_intent_id uuid,p_method text,p_amount bigint,p_key text,p_actor uuid,p_bank_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;prior public.cashier_buyin_movements%ROWTYPE;
 enabled boolean;shift_id uuid;received bigint;movement_id uuid;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','intent_not_found');END IF;
 -- Bank caller holds bank row first. Cash never locks a bank row.
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT s.enabled INTO enabled FROM private.v04_settings_v1 s WHERE s.club_id=t.club_id FOR SHARE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF i.club_id IS DISTINCT FROM t.club_id OR p_actor IS NULL OR NOT public.is_club_cashier(p_actor,i.club_id) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM public.cashier_buyin_movements WHERE club_id=i.club_id AND idempotency_key=p_key;
 IF FOUND THEN
  IF prior.v04_intent_id IS DISTINCT FROM i.id OR prior.amount<>p_amount OR prior.method<>p_method
   OR prior.bank_transaction_id IS DISTINCT FROM p_bank_id THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true,'movement_id',prior.id);
 END IF;
 IF NOT coalesce(enabled,false) OR NOT public.cashier_tour_active_v1(i.club_id) THEN RETURN jsonb_build_object('ok',false,'error','v04_disabled');END IF;
 IF i.status NOT IN('open','funding') OR i.expires_at<=clock_timestamp()
 OR t.status IN('completed','cancelled') OR public.is_tournament_registration_closed(t.id) THEN
  RETURN jsonb_build_object('ok',false,'error','intent_requires_review');END IF;
 IF NOT EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.player_id=i.player_id AND a.quote_hash=i.quote_hash) THEN
  RETURN jsonb_build_object('ok',false,'error','quote_not_accepted');END IF;
 IF (i.quote->>'buy_in')::bigint IS DISTINCT FROM t.buy_in::bigint
 OR(i.quote->>'rake')::bigint IS DISTINCT FROM coalesce(t.rake_amount,0)::bigint
 OR(i.quote->>'service_fee')::bigint IS DISTINCT FROM coalesce(t.service_fee_amount,0)::bigint THEN
  RETURN jsonb_build_object('ok',false,'error','quote_changed_requires_review');END IF;
 IF p_method NOT IN('cash','bank') OR p_amount IS NULL OR p_amount<=0 OR p_amount>9007199254740991
 OR(p_method='cash' AND p_bank_id IS NOT NULL) OR(p_method='bank' AND p_bank_id IS NULL) THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_receipt');END IF;
 IF EXISTS(SELECT 1 FROM public.tournament_registrations WHERE tournament_id=i.tournament_id AND player_id=i.player_id AND status IN('pending','confirmed')) THEN
  RETURN jsonb_build_object('ok',false,'error','legacy_registration_requires_review');END IF;
 SELECT coalesce(sum(amount),0) INTO received FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id AND purpose='buyin_deposit_v2';
 IF p_method='cash' AND received+p_amount>(i.quote->>'maximum_total')::bigint THEN
  RETURN jsonb_build_object('ok',false,'error','amount_exceeds_accepted_ceiling');END IF;
 IF p_method='cash' THEN
  SELECT s.id INTO shift_id FROM public.cashier_till_shifts s WHERE s.club_id=i.club_id AND s.closed_at IS NULL FOR UPDATE;
  IF shift_id IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open');END IF;
  IF NOT public.is_club_cashier(p_actor,i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 END IF;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,v04_intent_id,shift_id,bank_transaction_id,
  direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
 VALUES(i.club_id,i.tournament_id,i.id,shift_id,p_bank_id,'in',p_method,'buyin_deposit_v2',p_amount,0,p_actor,p_key) RETURNING id INTO movement_id;
 UPDATE private.v04_intents_v1 SET status='funding' WHERE id=i.id;
 RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',false,'movement_id',movement_id);
END $$;
CREATE FUNCTION public.cashier_record_intent_cash_v2(p_intent_id uuid,p_amount bigint,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 RETURN private.v04_record_funding_v1(p_intent_id,'cash',p_amount,'v04cash:'||p_request_id::text,auth.uid(),NULL);
END $$;
CREATE FUNCTION public.cashier_record_intent_bank_v2(p_bank_transaction_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bank_transactions%ROWTYPE;actor uuid;club uuid;club_count integer;i private.v04_intents_v1%ROWTYPE;
 reference text;matches integer;result jsonb;prior public.cashier_buyin_movements%ROWTYPE;BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT system_actor_id INTO actor FROM public.sepay_system_settings WHERE auto_confirm_enabled=true LIMIT 1;
 SELECT * INTO b FROM public.bank_transactions WHERE id=p_bank_transaction_id FOR UPDATE;
 IF NOT FOUND OR actor IS NULL OR b.provider<>'sepay' OR b.api_verified_at IS NULL
 OR b.transfer_type IS DISTINCT FROM 'in' OR b.amount IS NULL OR b.amount<=0 THEN RETURN jsonb_build_object('handled',false);END IF;
 SELECT count(DISTINCT club_id),min(club_id::text)::uuid INTO club_count,club FROM public.platform_bank_accounts
  WHERE account_number=b.account_number AND is_active AND club_id IS NOT NULL;
 IF club_count<>1 OR NOT public.is_club_cashier(actor,club) THEN RETURN jsonb_build_object('handled',false);END IF;
 SELECT * INTO prior FROM public.cashier_buyin_movements WHERE bank_transaction_id=b.id;
 IF FOUND THEN
  IF prior.v04_intent_id IS NULL OR prior.club_id IS DISTINCT FROM club
   OR prior.method<>'bank' OR prior.purpose<>'buyin_deposit_v2' OR prior.direction<>'in'
   OR prior.amount IS DISTINCT FROM b.amount THEN RETURN jsonb_build_object('handled',false);END IF;
  RETURN private.v04_intent_receipt_v1(prior.v04_intent_id)||jsonb_build_object('handled',true,'replayed',true,'movement_id',prior.id);
 END IF;
 IF b.status<>'unmatched' THEN RETURN jsonb_build_object('handled',false);END IF;
 SELECT count(DISTINCT x[1]),min(x[1]) INTO matches,reference FROM regexp_matches(upper(coalesce(b.content,'')||' '||coalesce(b.txn_ref,'')),'\m(VINQ[0-9A-F]{12})\M','g') x;
 IF matches<>1 THEN RETURN jsonb_build_object('handled',false);END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE reference_code=reference AND club_id=club;
 IF NOT FOUND THEN RETURN jsonb_build_object('handled',false,'review','intent_not_found');END IF;
 result:=private.v04_record_funding_v1(i.id,'bank',b.amount,'v04bank:'||b.id::text,actor,b.id);
 IF coalesce((result->>'ok')::boolean,false) THEN
  UPDATE public.bank_transactions SET status='matched',processed_at=clock_timestamp(),club_id=club WHERE id=b.id;
  RETURN result||jsonb_build_object('handled',true);
 END IF;
 RETURN result||jsonb_build_object('handled',false);
END $$;

REVOKE ALL ON FUNCTION private.v04_immutable_v1(),private.v04_quote_immutable_v1(),private.v04_intent_receipt_v1(uuid),
 private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_create_buyin_intent_v2(uuid,uuid),public.cashier_get_buyin_intent_v2(uuid),
 public.cashier_accept_buyin_quote_v2(uuid,text,uuid),public.cashier_record_intent_cash_v2(uuid,bigint,uuid),
 public.cashier_record_intent_bank_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_create_buyin_intent_v2(uuid,uuid),public.cashier_get_buyin_intent_v2(uuid),
 public.cashier_accept_buyin_quote_v2(uuid,text,uuid),public.cashier_record_intent_cash_v2(uuid,bigint,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cashier_record_intent_bank_v2(uuid) TO service_role;
DO $constraints$
DECLARE actual jsonb;
BEGIN
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO actual
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND convalidated;
 IF actual IS DISTINCT FROM $expected${
  "cashier_buyin_movements_amount_check": "9df63ccf21ac06a68877d7847b1a14db",
  "cashier_buyin_movements_check": "1119974a9b5e53e7b11d47f175b5337b",
  "cashier_buyin_movements_direction_check": "cc2f39653bf349dab6cfeb2cacf83a94",
  "cashier_buyin_movements_method_check": "72fac19a3e8221edb1c1213e724fc1f5",
  "cashier_satellite_funding_phase_v1": "c04ff4b1370437e01841a9fa17f6db96",
  "cashier_buyin_movements_pkey": "4c6419b3704337bbfe50f018842a9ad3",
  "cashier_buyin_movements_bank_transaction_id_fkey": "c6aa37a88df1fa1b3ae5fef43e052bb8",
  "cashier_buyin_movements_club_id_fkey": "960608ae0abcec467f9676dd2889ca3d",
  "cashier_buyin_movements_refund_id_fkey": "d2a06dde93886d0c4ce6fad6051533f9",
  "cashier_buyin_movements_registration_id_fkey": "2fc54c9faea60d528f03f1e70092f924",
  "cashier_buyin_movements_shift_id_fkey": "a863a2c2fe6bcda17de2d2d84f2a7985",
  "cashier_buyin_movements_tournament_id_fkey": "c67242c9156e672b9f2766c3484ef647",
  "cashier_buyin_movements_prize_payment_id_fkey": "03df0c43947857abb3b3a5d1f7d85f6f",
  "cashier_buyin_movements_club_expense_cash_receipt_id_fkey": "eb1effdeb7e6176db89aefe4b201ff66",
  "cashier_manual_bank_source_v1": "9b7808b4ae4991723e2887847c96ed1b",
  "cashier_expense_source_shape": "2fedd2d6177ee3d64ef905adafc685af",
  "cashier_buyin_movements_v04_intent_id_fkey": "123504077f1b9ecd01513e17aabded86",
  "cashier_buyin_movements_purpose_check": "10eb8677e58ff95a61a573e210b7c883",
  "cashier_movement_shape": "a688b093a1208db0601893509e4b38cb",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_movement_contract_drift'; END IF;
END $constraints$;
DO $verify$
DECLARE item record;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('private.v04_immutable_v1()','1183d7655a6a14dcaf455f26b1bcd7a2','{postgres=X/postgres}'),
  ('private.v04_quote_immutable_v1()','83ada1ca4d69a470725f714d51413553','{postgres=X/postgres}'),
  ('public.cashier_record_intent_cash_v2(uuid,bigint,uuid)','6a2b3574a6dc614085436f85b1fa5a17','{postgres=X/postgres,authenticated=X/postgres}'),
  ('private.v04_intent_receipt_v1(uuid)','b0276e6721ae094231d2af428bf34a96','{postgres=X/postgres}'),
  ('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)','26d4bb9c4b8881bbdc016f290a077c1b','{postgres=X/postgres}'),
  ('public.cashier_create_buyin_intent_v2(uuid,uuid)','39a911faab6866a81b3a3fdefe4bff7f','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_accept_buyin_quote_v2(uuid,text,uuid)','7e7975d2fa94d525d773f3b90f52d148','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_get_buyin_intent_v2(uuid)','ebcb14975d6090bc868c78c4a3d735ce','{postgres=X/postgres,authenticated=X/postgres}'),
  ('public.cashier_record_intent_bank_v2(uuid)','e57ddaa52927dc0ea94d3198dc6d5eec','{postgres=X/postgres,service_role=X/postgres}')
 ) AS expected(signature,digest,permissions) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=to_regprocedure(item.signature)
    AND proowner='postgres'::regrole AND proacl::text=item.permissions
    AND md5(replace(pg_get_functiondef(oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_funding_result_drift %',item.signature; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_class WHERE oid IN ('private.v04_settings_v1'::regclass,
   'private.v04_intents_v1'::regclass,'private.v04_quote_acceptance_v1'::regclass)
   AND relrowsecurity AND relowner='postgres'::regrole)<>3
 THEN RAISE EXCEPTION 'v04_funding_table_drift'; END IF;
END $verify$;
COMMIT;
