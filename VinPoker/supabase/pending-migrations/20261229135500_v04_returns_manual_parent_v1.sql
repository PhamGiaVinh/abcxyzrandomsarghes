-- CRITICAL pending. Quiesce writers. Use after V04 cashier reads on the PT/expense/prize/manual parent.
-- One atomic alternative to the six steps 20261208024000 through 20261208033000.
-- No activation. After any use retain facts and repair forward.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE public.cashier_buyin_movements IN ACCESS EXCLUSIVE MODE;
LOCK TABLE private.v04_settings_v1,private.v04_intents_v1,private.v04_commits_v1,private.v04_allocations_v1
 IN SHARE ROW EXCLUSIVE MODE;
DO $parent$
BEGIN
 IF current_user<>'postgres' OR (SELECT nspowner FROM pg_namespace WHERE nspname='private') IS DISTINCT FROM 'postgres'::regrole
 OR md5(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure))<>'39848a6c5466b391af322869bebeee05'
 OR md5(pg_get_functiondef('private.v04_immutable_v1()'::regprocedure))<>'1183d7655a6a14dcaf455f26b1bcd7a2'
 OR md5(pg_get_functiondef('public.is_club_cashier(uuid,uuid)'::regprocedure))<>'7e84bab5c7fbf01cf80bb3e0b8f17ef6'
 THEN RAISE EXCEPTION 'v04_returns_parent_drift'; END IF;
 IF EXISTS (SELECT FROM private.v04_settings_v1 WHERE enabled)
 OR EXISTS (SELECT FROM private.v04_intents_v1)
 OR EXISTS (SELECT FROM private.v04_commits_v1)
 OR EXISTS (SELECT FROM private.v04_allocations_v1)
 THEN RAISE EXCEPTION 'v04_returns_in_use'; END IF;
END $parent$;
DO $catalog$
DECLARE item record; checks jsonb;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.cashier_complete_refund_v1(uuid, bigint, bigint, text, text)','6deaba8f9cf97a6b53ea4a8748be7c6a','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_request_refund_v1(uuid, text)','da7ad1b447fe0fa6b799600c8a589eb0','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_cashflow_range_v1(uuid, timestamp with time zone, timestamp with time zone)','a995269b84c40535f59ce098be796737','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_intent_receipt_v1(uuid)','a4f98a97617f862e3bd61c5c6bf931bb','{postgres=X/postgres}',false),
  ('private.v04_conservation_v1()','d9dde85565d525dbe0c2a9834d030eaf','{postgres=X/postgres}',true),
  ('public.cashier_shift_summary_v1(uuid)','436e38d070255a5e05ccc8628522023c','{postgres=X/postgres,authenticated=X/postgres}',true)
 ) AS expected(sig,digest,permissions,definer) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(item.sig)
   AND p.proowner='postgres'::regrole AND p.prosecdef=item.definer AND p.proacl::text=item.permissions
   AND md5(pg_get_functiondef(p.oid))=item.digest)
  THEN RAISE EXCEPTION 'v04_returns_catalog_drift %',item.sig; END IF;
 END LOOP;
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO checks
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass;
 IF checks IS DISTINCT FROM $expected${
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
 THEN RAISE EXCEPTION 'v04_returns_movement_drift'; END IF;
END $catalog$;
DO $names$
BEGIN
 IF EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname||'.'||p.proname IN (
  'private.v04_cash_return_conservation_v1',
  'public.cashier_return_unallocated_cash_v2',
  'private.v04_bank_return_review_receipt_v1',
  'public.cashier_get_unallocated_bank_return_v2',
  'private.v04_bank_return_review_check_v1',
  'private.v04_funding_summary_v1',
  'public.cashier_request_unallocated_bank_return_v2',
  'private.v04_bank_payout_check_v1',
  'public.cashier_complete_unallocated_bank_return_v2'))
 THEN RAISE EXCEPTION 'v04_returns_names_in_use'; END IF;
END $names$;
ALTER TABLE public.cashier_buyin_movements
 DROP CONSTRAINT cashier_movement_shape, DROP CONSTRAINT cashier_buyin_movements_purpose_check;
ALTER TABLE public.cashier_buyin_movements
 ADD CONSTRAINT cashier_buyin_movements_purpose_check CHECK (((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text, 'prize_payout'::text, 'dealer_pt_wage'::text, 'club_expense'::text])) OR (purpose = 'buyin_deposit_v2'::text) OR (purpose = 'buyin_deposit_return_v2'::text))),
 ADD CONSTRAINT cashier_movement_shape CHECK ((((v04_intent_id IS NULL) AND (((((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text])) AND (prize_payment_id IS NULL) AND (((purpose = 'drawer_adjustment'::text) AND (method = 'cash'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (bank_transaction_id IS NULL)) OR ((purpose = 'buyin'::text) AND (direction = 'in'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (bank_transaction_id IS NOT NULL) AND (shift_id IS NULL)))) OR ((purpose = 'refund'::text) AND (direction = 'out'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NOT NULL) AND (bank_transaction_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL)))))) OR ((purpose = 'prize_payout'::text) AND (prize_payment_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (applied_amount = amount))) AND (manual_bank_receipt_id IS NULL)) OR ((manual_bank_receipt_id IS NOT NULL) AND (purpose = 'buyin'::text) AND (direction = 'in'::text) AND (method = 'bank'::text) AND (registration_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (refund_id IS NULL) AND (shift_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL)) OR ((purpose = 'dealer_pt_wage'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NOT NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)) OR ((purpose = 'club_expense'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (club_expense_cash_receipt_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)))) OR ((dealer_pt_wage_payment_id IS NULL) AND (club_expense_cash_receipt_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (prize_payment_id IS NULL) AND ((purpose = 'buyin_deposit_v2'::text) AND (direction = 'in'::text) AND (v04_intent_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (applied_amount = 0) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL) AND (bank_transaction_id IS NOT NULL))))) OR ((dealer_pt_wage_payment_id IS NULL) AND (club_expense_cash_receipt_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (prize_payment_id IS NULL) AND (purpose = 'buyin_deposit_return_v2'::text) AND (direction = 'out'::text) AND (method = 'cash'::text) AND (v04_intent_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (shift_id IS NOT NULL) AND (applied_amount = 0)) OR ((dealer_pt_wage_payment_id IS NULL) AND (club_expense_cash_receipt_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (prize_payment_id IS NULL) AND (purpose = 'buyin_deposit_return_v2'::text) AND (direction = 'out'::text) AND (method = 'bank'::text) AND (v04_intent_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (shift_id IS NULL) AND (applied_amount = 0))));
CREATE TABLE private.v04_cash_return_requests_v1(
 club_id uuid NOT NULL REFERENCES public.clubs(id),request_id uuid NOT NULL,
 intent_id uuid NOT NULL REFERENCES private.v04_intents_v1(id),
 return_movement_id uuid NOT NULL UNIQUE REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),action text NOT NULL CHECK(action IN('return_surplus','cancel_intent')),
 reason text NOT NULL CHECK(length(btrim(reason))>=8),evidence text NOT NULL CHECK(length(btrim(evidence))>=8),
 actor_id uuid NOT NULL,PRIMARY KEY(club_id,request_id)
);
CREATE TABLE private.v04_cash_return_splits_v1(
 return_movement_id uuid NOT NULL REFERENCES private.v04_cash_return_requests_v1(return_movement_id),
 source_movement_id uuid NOT NULL REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),PRIMARY KEY(return_movement_id,source_movement_id)
);
ALTER TABLE private.v04_cash_return_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_cash_return_splits_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_cash_return_requests_v1,private.v04_cash_return_splits_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_cash_return_request_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_cash_return_requests_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE TRIGGER v04_cash_return_split_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_cash_return_splits_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();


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


CREATE TABLE private.v04_bank_out_refs_v1(
 club_id uuid NOT NULL REFERENCES public.clubs(id),bank_reference text NOT NULL CHECK(length(btrim(bank_reference))>=4),
 kind text NOT NULL CHECK(kind IN('intent_return','registration_refund')),object_id uuid NOT NULL,
 movement_id uuid NOT NULL UNIQUE REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),actor_id uuid NOT NULL,evidence text NOT NULL CHECK(length(btrim(evidence))>=8),
 PRIMARY KEY(club_id,bank_reference),UNIQUE(kind,object_id)
);
CREATE TABLE private.v04_bank_return_completions_v1(
 request_id uuid PRIMARY KEY REFERENCES private.v04_bank_return_requests_v1(id),
 movement_id uuid NOT NULL UNIQUE REFERENCES public.cashier_buyin_movements(id),
 bank_reference text NOT NULL CHECK(length(btrim(bank_reference))>=4),
 evidence text NOT NULL CHECK(length(btrim(evidence))>=8),paid_by uuid NOT NULL,
 paid_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.v04_bank_out_refs_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_bank_return_completions_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_bank_out_refs_v1,private.v04_bank_return_completions_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_bank_out_reference_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_bank_out_refs_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE TRIGGER v04_bank_return_completion_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_bank_return_completions_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();


CREATE OR REPLACE FUNCTION public.cashier_complete_refund_v1(p_refund_id uuid, p_cash_amount bigint, p_bank_amount bigint, p_bank_reference text, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_ref public.cashier_refund_requests%ROWTYPE;
  v_reg public.tournament_registrations%ROWTYPE; v_tour public.tournaments%ROWTYPE;
  v_shift uuid; v_paid bigint; v_bank_movement uuid;
BEGIN
  IF v_actor IS NULL OR p_cash_amount IS NULL OR p_bank_amount IS NULL
    OR p_cash_amount<0 OR p_bank_amount<0 OR length(btrim(coalesce(p_evidence,'')))<8 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  IF p_bank_amount>0 THEN
    SELECT * INTO v_ref FROM public.cashier_refund_requests WHERE id=p_refund_id;
    IF NOT FOUND OR NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
    IF v_ref.status='paid' THEN RETURN jsonb_build_object('ok',true,'already_paid',true);END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('v04-bank-out:'||v_ref.club_id::text||':'||btrim(coalesce(p_bank_reference,'')),0));
  END IF;
  SELECT * INTO v_ref FROM public.cashier_refund_requests WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF v_ref.status='paid' THEN RETURN jsonb_build_object('ok',true,'already_paid',true); END IF;
  IF v_ref.status NOT IN ('requested','floor_cleared')
    OR p_cash_amount+p_bank_amount<>v_ref.amount THEN
    RETURN jsonb_build_object('ok',false,'error','refund_amount_or_status_invalid'); END IF;
  IF p_bank_amount>0 AND length(btrim(coalesce(p_bank_reference,'')))<4 THEN
    RETURN jsonb_build_object('ok',false,'error','bank_reference_required'); END IF;
  SELECT * INTO v_reg FROM public.tournament_registrations WHERE id=v_ref.registration_id FOR UPDATE;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=v_ref.tournament_id FOR UPDATE;
  IF v_ref.club_id IS DISTINCT FROM v_tour.club_id
    OR v_reg.club_id IS DISTINCT FROM v_ref.club_id
    OR v_reg.tournament_id IS DISTINCT FROM v_ref.tournament_id THEN
    RETURN jsonb_build_object('ok',false,'error','refund_scope_mismatch'); END IF;
  IF v_reg.status NOT IN ('pending','confirmed') OR v_tour.status IN ('completed','cancelled')
    OR public.is_tournament_registration_closed(v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_prize_payments WHERE tournament_id=v_tour.id) THEN
    RETURN jsonb_build_object('ok',false,'error','refund_window_closed'); END IF;
  v_paid := private.v04_registration_paid_v1(v_reg.id);
  IF v_paid<>v_ref.amount OR v_ref.amount<>v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',false,'error','verified_payment_history_required'); END IF;
  -- A new request bypasses Floor only for this registration's unseated,
  -- unplayed waiting state. Historical/busted turns retain the v1 Floor path.
  IF v_ref.status='requested' AND (v_reg.status<>'pending'
    OR v_reg.cashier_seating_error IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.registration_id=v_reg.id)
    OR EXISTS(SELECT 1 FROM public.seat_draw_receipts d WHERE d.registration_id=v_reg.id)) THEN
    RETURN jsonb_build_object('ok',false,'error','floor_clearance_required'); END IF;
  -- Cashier auto-seating locks this same registration. If it wins the race,
  -- this check refuses payout; active play is never cleared here.
  IF EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.registration_id=v_reg.id
    AND (e.status NOT IN ('busted','registered','cancelled') OR
      (e.status='busted' AND (e.current_stack IS DISTINCT FROM 0 OR e.busted_at IS NULL))))
    OR EXISTS(SELECT 1 FROM public.tournament_seats s JOIN public.tournament_entries e ON e.id=s.entry_id
      WHERE e.registration_id=v_reg.id AND (s.is_active IS DISTINCT FROM false OR s.chip_count IS NULL OR s.chip_count<0 OR
       (s.chip_count<>0 AND NOT COALESCE(
         e.status='busted' AND e.current_stack=0 AND e.busted_at IS NOT NULL
         AND s.tournament_id=e.tournament_id AND s.player_id=e.player_id AND s.entry_number=e.entry_no
         AND EXISTS(SELECT 1 FROM public.tournament_seats terminal
           WHERE terminal.id=e.seat_id AND terminal.entry_id=e.id AND terminal.status='busted'
             AND terminal.is_active=false AND terminal.tournament_id=e.tournament_id
             AND terminal.player_id=e.player_id AND terminal.entry_number=e.entry_no),false)))) THEN
    RETURN jsonb_build_object('ok',false,'error','active_seat_or_chips'); END IF;
  IF NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
  IF p_bank_amount>0 AND (EXISTS(SELECT 1 FROM private.v04_bank_out_refs_v1 WHERE club_id=v_ref.club_id AND bank_reference=btrim(p_bank_reference))
   OR EXISTS(SELECT 1 FROM public.cashier_refund_requests f JOIN public.cashier_buyin_movements m ON m.refund_id=f.id
    WHERE f.club_id=v_ref.club_id AND f.status='paid' AND f.bank_reference=btrim(p_bank_reference) AND m.method='bank' AND m.direction='out' AND m.purpose='refund')) THEN
    RETURN jsonb_build_object('ok',false,'error','bank_reference_already_used');END IF;
  IF p_cash_amount>0 THEN
    SELECT id INTO v_shift FROM public.cashier_till_shifts WHERE club_id=v_ref.club_id
      AND closed_at IS NULL FOR UPDATE;
    IF v_shift IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open'); END IF;
    IF NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
    INSERT INTO public.cashier_buyin_movements
      (club_id,tournament_id,registration_id,shift_id,refund_id,direction,method,purpose,
       amount,applied_amount,actor_id,idempotency_key,reason)
    VALUES(v_ref.club_id,v_ref.tournament_id,v_ref.registration_id,v_shift,v_ref.id,'out','cash','refund',
      p_cash_amount,p_cash_amount,v_actor,'refund:cash:'||v_ref.id::text,v_ref.reason);
  END IF;
  IF p_bank_amount>0 THEN
    INSERT INTO public.cashier_buyin_movements
      (club_id,tournament_id,registration_id,refund_id,direction,method,purpose,
       amount,applied_amount,actor_id,idempotency_key,reason)
    VALUES(v_ref.club_id,v_ref.tournament_id,v_ref.registration_id,v_ref.id,'out','bank','refund',
      p_bank_amount,p_bank_amount,v_actor,'refund:bank:'||v_ref.id::text,btrim(p_bank_reference)) RETURNING id INTO v_bank_movement;
    INSERT INTO private.v04_bank_out_refs_v1 VALUES(v_ref.club_id,btrim(p_bank_reference),'registration_refund',v_ref.id,v_bank_movement,p_bank_amount,v_actor,btrim(p_evidence));
  END IF;
  UPDATE public.cashier_refund_requests SET status='paid',paid_by=v_actor,paid_at=now(),
    bank_reference=nullif(btrim(coalesce(p_bank_reference,'')),''),evidence=btrim(p_evidence)
    WHERE id=v_ref.id;
  UPDATE public.tournament_entries SET status='cancelled',current_stack=0
    WHERE registration_id=v_reg.id AND status='registered';
  UPDATE public.seat_draw_receipts SET status='cancelled',cancelled_at=now()
    WHERE registration_id=v_reg.id AND status IN ('issued','printed');
  UPDATE public.tournament_registrations SET status='cancelled',cancelled_at=now(),
    cancelled_by=v_actor,cancellation_reason='cashier_refund:'||v_ref.id::text WHERE id=v_reg.id;
  IF NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN
    RAISE EXCEPTION 'refund_actor_revoked_during_persistence' USING ERRCODE='VP385'; END IF;
  RETURN jsonb_build_object('ok',true,'refund_id',v_ref.id,'amount',v_ref.amount);
EXCEPTION WHEN SQLSTATE 'VP385' THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
END $function$;

CREATE OR REPLACE FUNCTION public.cashier_request_refund_v1(p_registration_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_reg public.tournament_registrations%ROWTYPE; v_tour public.tournaments%ROWTYPE;
  v_paid bigint; v_existing public.cashier_refund_requests%ROWTYPE; v_id uuid;
BEGIN
  IF v_actor IS NULL OR length(btrim(coalesce(p_reason,'')))<8 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  SELECT * INTO v_reg FROM public.tournament_registrations WHERE id=p_registration_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_club_cashier(v_actor,v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT * INTO v_existing FROM public.cashier_refund_requests WHERE registration_id=v_reg.id;
  IF FOUND THEN RETURN jsonb_build_object('ok',true,'refund_id',v_existing.id,'status',v_existing.status); END IF;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;
  IF v_reg.club_id IS DISTINCT FROM v_tour.club_id THEN
    RETURN jsonb_build_object('ok',false,'error','registration_club_mismatch'); END IF;
  IF v_reg.status NOT IN ('pending','confirmed') OR v_tour.status IN ('completed','cancelled')
    OR public.is_tournament_registration_closed(v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_prize_payments WHERE tournament_id=v_tour.id) THEN
    RETURN jsonb_build_object('ok',false,'error','refund_window_closed'); END IF;
  v_paid := private.v04_registration_paid_v1(v_reg.id);
  IF v_paid<>v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',false,'error','verified_payment_history_required'); END IF;
  INSERT INTO public.cashier_refund_requests
    (club_id,tournament_id,registration_id,amount,reason,requested_by)
  VALUES(v_reg.club_id,v_reg.tournament_id,v_reg.id,v_reg.total_pay,btrim(p_reason),v_actor)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok',true,'refund_id',v_id,'status','requested','amount',v_reg.total_pay);
END $function$;

CREATE OR REPLACE FUNCTION public.cashier_cashflow_range_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_cash jsonb; v_entries jsonb; v_variance bigint;
  v_adjustments bigint;
  v_unmatched_verified_bank bigint;
BEGIN
  IF v_actor IS NULL OR p_club_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_from>=p_to
    OR p_to-p_from>interval '400 days' THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  IF NOT (public.is_club_cashier(v_actor,p_club_id)
    OR EXISTS(SELECT 1 FROM public.club_accountants a WHERE a.club_id=p_club_id AND a.user_id=v_actor)
    OR EXISTS(SELECT 1 FROM public.user_roles u WHERE u.user_id=v_actor AND u.role='super_admin')) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT jsonb_build_object(
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'dealer_pt_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='dealer_pt_wage'),0),
    'club_expense_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='club_expense'),0),
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0))
    INTO v_cash FROM public.cashier_buyin_movements
     WHERE club_id=p_club_id AND created_at>=p_from AND created_at<p_to;
  SELECT coalesce(sum(b.amount),0) INTO v_unmatched_verified_bank
    FROM public.bank_transactions b
    WHERE b.provider='sepay' AND b.status='unmatched' AND b.transfer_type='in'
      AND b.api_verified_at IS NOT NULL AND b.amount>0
      AND coalesce(b.occurred_at,b.created_at)>=p_from
      AND coalesce(b.occurred_at,b.created_at)<p_to
      AND EXISTS(SELECT 1 FROM public.platform_bank_accounts a
        WHERE a.account_number=b.account_number AND a.club_id=p_club_id AND a.is_active)
      AND NOT EXISTS(SELECT 1 FROM public.platform_bank_accounts a
        WHERE a.account_number=b.account_number AND a.club_id IS DISTINCT FROM p_club_id
          AND a.club_id IS NOT NULL AND a.is_active)
      AND NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
        WHERE m.bank_transaction_id=b.id);
  WITH events AS (
    -- Payment is cash flow; allocation happens only after a seat/entry is
    -- confirmed. Paid registrations waiting for a table remain unallocated.
    SELECT r.id,r.buy_in,r.price_snapshot,r.confirmed_at AS event_at,1 AS sign
      FROM public.tournament_registrations r
      WHERE r.club_id=p_club_id AND r.cashier_paid_at IS NOT NULL
        AND r.confirmed_at>=p_from AND r.confirmed_at<p_to
    UNION ALL
    SELECT r.id,r.buy_in,r.price_snapshot,f.paid_at,-1
      FROM public.cashier_refund_requests f
      JOIN public.tournament_registrations r ON r.id=f.registration_id
      WHERE f.club_id=p_club_id AND f.status='paid' AND r.confirmed_at IS NOT NULL
        AND f.paid_at>=p_from AND f.paid_at<p_to
  )
  SELECT jsonb_build_object('prize_delta',coalesce(sum(sign*buy_in),0),
    'fees_delta',coalesce(sum(sign*((price_snapshot->>'rake')::bigint
      +(price_snapshot->>'service_fee')::bigint+(price_snapshot->>'platform_fee')::bigint))
      FILTER (WHERE price_snapshot ?& array['rake','service_fee','platform_fee']),0),
    'unclassified_entries',count(DISTINCT id) FILTER
      (WHERE price_snapshot IS NULL OR NOT (price_snapshot ?& array['rake','service_fee','platform_fee'])))
    INTO v_entries FROM events;
  SELECT coalesce(sum(variance_cash),0) INTO v_variance FROM public.cashier_till_shifts
    WHERE club_id=p_club_id AND closed_at>=p_from AND closed_at<p_to;
  SELECT coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END),0)
    INTO v_adjustments FROM public.cashier_buyin_movements
    WHERE club_id=p_club_id AND purpose='drawer_adjustment'
      AND created_at>=p_from AND created_at<p_to;
  RETURN jsonb_build_object('ok',true,'club_id',p_club_id,'from',p_from,'to',p_to,
    'cash_flow',v_cash,'unmatched_verified_bank',v_unmatched_verified_bank,
    'entry_allocation',v_entries,'closed_shift_variance',v_variance,
    'drawer_adjustments',v_adjustments,'v04_funding',private.v04_funding_summary_v1(p_club_id,p_from,p_to,NULL));
END $function$;

CREATE OR REPLACE FUNCTION private.v04_intent_receipt_v1(p_intent_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('ok',true,'workflow','v04_funding_v2','intent_id',i.id,'club_id',i.club_id,
 'tournament_id',i.tournament_id,'player_id',i.player_id,'reference_code',i.reference_code,'quote',i.quote,
 'quote_hash',i.quote_hash,'status',i.status,'expires_at',i.expires_at,
 'accepted',EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.quote_hash=i.quote_hash AND a.player_id=i.player_id),
 'received',f.received,'applied',coalesce(c.total_pay,0),'unallocated',f.received-coalesce(c.total_pay,0)-cash_return.amount,'returned_unallocated_amount',cash_return.amount,'net_received',f.received-cash_return.amount-returned.amount,
 'registration_id',c.registration_id,'free_rake_awarded',coalesce(c.free_rake_awarded,false),
 'registration_status',r.status,'refund_status',refund.status,
 'refunded_amount',returned.amount,'net_applied',coalesce(c.total_pay,0)-returned.amount,
 'admission_state',CASE WHEN c.intent_id IS NULL THEN 'not_committed' ELSE 'committed' END)
 FROM private.v04_intents_v1 i LEFT JOIN private.v04_commits_v1 c ON c.intent_id=i.id
 LEFT JOIN public.tournament_registrations r ON r.id=c.registration_id
 LEFT JOIN public.cashier_refund_requests refund ON refund.registration_id=c.registration_id
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) AS amount FROM public.cashier_buyin_movements m
 WHERE m.registration_id=c.registration_id AND m.purpose='refund' AND m.direction='out') returned
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) received FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in') f CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) AS amount FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_return_v2' AND m.direction='out') cash_return WHERE i.id=p_intent_id;
$function$;

CREATE OR REPLACE FUNCTION private.v04_conservation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE k uuid:=NEW.intent_id;c private.v04_commits_v1%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
 r public.tournament_registrations%ROWTYPE;
BEGIN
 SELECT * INTO c FROM private.v04_commits_v1 WHERE intent_id=k;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=k;
 SELECT * INTO r FROM public.tournament_registrations WHERE id=c.registration_id;
 IF r.club_id IS DISTINCT FROM i.club_id OR r.tournament_id IS DISTINCT FROM i.tournament_id
 OR r.player_id IS DISTINCT FROM i.player_id OR r.total_pay IS DISTINCT FROM c.total_pay
 OR r.used_free_rake IS DISTINCT FROM c.free_rake_awarded
 OR c.total_pay>(i.quote->>'maximum_total')::bigint
 OR (SELECT coalesce(sum(a.amount),0) FROM private.v04_allocations_v1 a WHERE a.intent_id=k)<>c.total_pay
 OR EXISTS(SELECT 1 FROM private.v04_allocations_v1 a JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
  WHERE a.intent_id=k AND (m.v04_intent_id IS DISTINCT FROM k OR m.club_id IS DISTINCT FROM i.club_id
   OR m.tournament_id IS DISTINCT FROM i.tournament_id OR m.purpose<>'buyin_deposit_v2'
   OR m.direction<>'in' OR a.amount+coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0)
    +coalesce((SELECT sum(s.amount) FROM private.v04_bank_return_sources_v1 s JOIN private.v04_bank_return_completions_v1 done ON done.request_id=s.request_id WHERE s.source_movement_id=m.id),0)>m.amount)) THEN
 RAISE EXCEPTION 'v04_allocation_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $function$;

CREATE FUNCTION private.v04_cash_return_conservation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE key uuid;q private.v04_cash_return_requests_v1%ROWTYPE;
 m public.cashier_buyin_movements%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
BEGIN
 IF TG_TABLE_SCHEMA='public' THEN key:=NEW.id;ELSE key:=NEW.return_movement_id;END IF;
 SELECT * INTO q FROM private.v04_cash_return_requests_v1 WHERE return_movement_id=key;
 IF NOT FOUND THEN RAISE EXCEPTION 'v04_return_request_missing' USING ERRCODE='23514';END IF;
 SELECT * INTO m FROM public.cashier_buyin_movements WHERE id=key;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
 IF m.v04_intent_id IS DISTINCT FROM i.id OR m.club_id IS DISTINCT FROM i.club_id
 OR q.club_id IS DISTINCT FROM i.club_id OR m.tournament_id IS DISTINCT FROM i.tournament_id
 OR m.actor_id IS DISTINCT FROM q.actor_id OR m.amount IS DISTINCT FROM q.amount
 OR m.method<>'cash' OR m.direction<>'out' OR m.purpose<>'buyin_deposit_return_v2'
 OR (SELECT coalesce(sum(s.amount),0) FROM private.v04_cash_return_splits_v1 s WHERE s.return_movement_id=key)<>q.amount
 OR EXISTS(SELECT 1 FROM private.v04_cash_return_splits_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
  WHERE s.return_movement_id=key AND (src.v04_intent_id IS DISTINCT FROM i.id OR src.club_id IS DISTINCT FROM i.club_id
   OR src.tournament_id IS DISTINCT FROM i.tournament_id OR src.method<>'cash' OR src.direction<>'in' OR src.purpose<>'buyin_deposit_v2'))
 OR EXISTS(SELECT 1 FROM private.v04_cash_return_splits_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
  WHERE src.v04_intent_id=i.id GROUP BY src.id,src.amount HAVING sum(s.amount)+
   coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=src.id),0)>src.amount) THEN
 RAISE EXCEPTION 'v04_cash_return_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $function$;

CREATE FUNCTION public.cashier_return_unallocated_cash_v2(p_intent_id uuid, p_amount bigint, p_request_id uuid, p_action text, p_reason text, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;
 prior private.v04_cash_return_requests_v1%ROWTYPE;has_commit boolean;available bigint;remaining bigint;part bigint;
 shift uuid;movement uuid;src record;balance bigint;
BEGIN
 IF actor IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_amount IS NULL OR p_amount<=0 OR p_amount>9007199254740991 OR p_action IS NULL
 OR p_action NOT IN('return_surplus','cancel_intent') OR length(btrim(coalesce(p_reason,'')))<8
 OR length(btrim(coalesce(p_evidence,'')))<8 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v04-return:'||p_request_id::text,0));
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','intent_not_found');END IF;
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF i.club_id IS DISTINCT FROM t.club_id OR NOT public.is_club_cashier(actor,i.club_id) THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM private.v04_cash_return_requests_v1 WHERE club_id=i.club_id AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.intent_id IS DISTINCT FROM i.id OR prior.amount<>p_amount OR prior.action<>p_action
   OR prior.reason<>btrim(p_reason) OR prior.evidence<>btrim(p_evidence) OR prior.actor_id<>actor THEN
   RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true,'return_movement_id',prior.return_movement_id);
 END IF;
 has_commit:=EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id);
 IF (has_commit AND p_action<>'return_surplus') OR (NOT has_commit AND p_action<>'cancel_intent')
 OR (NOT has_commit AND i.status NOT IN('open','funding','needs_review')) THEN
 RETURN jsonb_build_object('ok',false,'error','return_action_conflict');END IF;
 SELECT coalesce(sum(m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
  -coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0)),0)
 INTO available FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='cash' AND m.direction='in';
 IF p_amount>available THEN RETURN jsonb_build_object('ok',false,'error','amount_exceeds_unallocated_cash','available',available);END IF;
 SELECT id INTO shift FROM public.cashier_till_shifts WHERE club_id=i.club_id AND closed_at IS NULL FOR UPDATE;
 IF shift IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open');END IF;
 IF NOT public.is_club_cashier(actor,i.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,v04_intent_id,shift_id,direction,method,purpose,
  amount,applied_amount,actor_id,idempotency_key,reason)
 VALUES(i.club_id,i.tournament_id,i.id,shift,'out','cash','buyin_deposit_return_v2',p_amount,0,actor,'v04returncash:'||p_request_id::text,btrim(p_reason)) RETURNING id INTO movement;
 INSERT INTO private.v04_cash_return_requests_v1(club_id,request_id,intent_id,return_movement_id,amount,action,reason,evidence,actor_id)
 VALUES(i.club_id,p_request_id,i.id,movement,p_amount,p_action,btrim(p_reason),btrim(p_evidence),actor);
 remaining:=p_amount;
 FOR src IN SELECT m.id,m.amount-coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=m.id),0)
  -coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=m.id),0) AS available
  FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.method='cash'
  AND m.direction='in' ORDER BY m.created_at,m.id LOOP
  EXIT WHEN remaining=0;part:=least(remaining,src.available);
  IF part>0 THEN INSERT INTO private.v04_cash_return_splits_v1 VALUES(movement,src.id,part);remaining:=remaining-part;END IF;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'v04_cash_return_insufficient_source' USING ERRCODE='23514';END IF;
 IF NOT has_commit THEN
  SELECT coalesce(sum(CASE WHEN purpose='buyin_deposit_v2' THEN amount ELSE -amount END),0) INTO balance
  FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id AND purpose IN('buyin_deposit_v2','buyin_deposit_return_v2');
  UPDATE private.v04_intents_v1 SET status=CASE WHEN balance=0 THEN 'cancelled' ELSE 'needs_review' END WHERE id=i.id;
 END IF;
 RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',false,'return_movement_id',movement);
END $function$;

CREATE FUNCTION private.v04_bank_return_review_receipt_v1(p_intent_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('ok',true,'status',CASE WHEN done.request_id IS NULL THEN 'pending_review' ELSE 'paid' END,'amount_paid',CASE WHEN done.request_id IS NULL THEN 0 ELSE q.amount END,'bank_reference',done.bank_reference,'paid_at',done.paid_at,
  'bank_return_request_id',q.id,'request_id',q.request_id,'intent_id',q.intent_id,'club_id',q.club_id,
  'player_id',i.player_id,'amount',q.amount,'action',q.action,'reason',q.reason,'requested_at',q.requested_at,
  'source_receipts',coalesce((SELECT jsonb_agg(jsonb_build_object('movement_id',s.source_movement_id,
   'bank_transaction_id',s.bank_transaction_id,'amount',s.amount,'verified_at',s.verified_at) ORDER BY s.source_movement_id)
   FROM private.v04_bank_return_sources_v1 s WHERE s.request_id=q.id),'[]'::jsonb))
 FROM private.v04_bank_return_requests_v1 q JOIN private.v04_intents_v1 i ON i.id=q.intent_id LEFT JOIN private.v04_bank_return_completions_v1 done ON done.request_id=q.id WHERE q.intent_id=p_intent_id;
$function$;

CREATE FUNCTION public.cashier_get_unallocated_bank_return_v2(p_intent_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE i private.v04_intents_v1%ROWTYPE;result jsonb;BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF auth.uid() IS NULL OR NOT FOUND OR NOT public.is_club_cashier(auth.uid(),i.club_id) THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 result:=private.v04_bank_return_review_receipt_v1(i.id);
 RETURN coalesce(result,jsonb_build_object('ok',true,'status','none','intent_id',i.id,'club_id',i.club_id));
END $function$;

CREATE FUNCTION private.v04_bank_return_review_check_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END $function$;

CREATE FUNCTION private.v04_funding_summary_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH receipts AS MATERIALIZED(
  SELECT m.id,m.amount,m.method,m.created_at,m.shift_id,
   CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from
    ELSE (m.method='cash' AND m.shift_id=p_shift_id) OR (m.method='bank' AND m.created_at>=p_from) END AS is_flow
  FROM public.cashier_buyin_movements m WHERE m.club_id=p_club_id AND m.purpose='buyin_deposit_v2'
   AND m.direction='in' AND m.created_at<p_to
 ), applied AS MATERIALIZED(
  SELECT a.amount,m.method,c.committed_at,
   c.committed_at>=p_from AND (p_shift_id IS NULL OR (m.method='cash' AND m.shift_id=p_shift_id)
    OR (m.method='bank' AND m.created_at>=p_from)) AS is_flow
  FROM private.v04_allocations_v1 a JOIN receipts m ON m.id=a.movement_id
   JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE c.committed_at<p_to
 ), returned AS MATERIALIZED(
  SELECT m.amount,m.method,m.registration_id,
   CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from
    ELSE (m.method='cash' AND m.shift_id=p_shift_id) OR (m.method='bank' AND m.created_at>=p_from) END AS is_flow
  FROM public.cashier_buyin_movements m JOIN private.v04_commits_v1 c ON c.registration_id=m.registration_id
  WHERE m.club_id=p_club_id AND m.purpose='refund' AND m.direction='out' AND m.created_at<p_to
 ), cash_returns AS MATERIALIZED(
 SELECT m.amount,CASE WHEN p_shift_id IS NULL THEN m.created_at>=p_from ELSE m.shift_id=p_shift_id END AS is_flow
 FROM public.cashier_buyin_movements m WHERE m.club_id=p_club_id AND m.purpose='buyin_deposit_return_v2'
 AND m.direction='out' AND m.method='cash' AND m.created_at<p_to
 ), bank_returns AS MATERIALIZED(
 SELECT m.amount,m.created_at>=p_from AS is_flow FROM public.cashier_buyin_movements m
 WHERE m.club_id=p_club_id AND m.purpose='buyin_deposit_return_v2' AND m.direction='out' AND m.method='bank' AND m.created_at<p_to
 )
 SELECT jsonb_build_object('flow_scope',CASE WHEN p_shift_id IS NULL THEN 'club_range' ELSE 'shift' END,
  'balance_scope','club','as_of',p_to,
  'received_cash_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='cash'),0),
  'received_bank_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='bank'),0),
  'applied_in_period',coalesce((SELECT sum(amount) FROM applied WHERE is_flow),0),
  'refunded_cash_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='cash'),0),
  'refunded_bank_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='bank'),0),
  'returned_unapplied_cash_in_period',coalesce((SELECT sum(amount) FROM cash_returns WHERE is_flow),0),'returned_unapplied_cash_at_end',coalesce((SELECT sum(amount) FROM cash_returns),0),'unapplied_cash_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='cash'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='cash'),0)-coalesce((SELECT sum(amount) FROM cash_returns),0),
  'returned_unapplied_bank_in_period',coalesce((SELECT sum(amount) FROM bank_returns WHERE is_flow),0),'returned_unapplied_bank_at_end',coalesce((SELECT sum(amount) FROM bank_returns),0),'unapplied_bank_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='bank'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='bank'),0)-coalesce((SELECT sum(amount) FROM bank_returns),0),
  'applied_at_end',coalesce((SELECT sum(amount) FROM applied),0),
  'refunded_at_end',coalesce((SELECT sum(amount) FROM returned),0),
  'net_applied_at_end',coalesce((SELECT sum(amount) FROM applied),0)-coalesce((SELECT sum(amount) FROM returned),0),
  'paid_waiting_at_end',coalesce((SELECT sum(c.total_pay-coalesce((SELECT sum(x.amount) FROM returned x WHERE x.registration_id=c.registration_id),0))
   FROM private.v04_commits_v1 c JOIN private.v04_intents_v1 i ON i.id=c.intent_id
    JOIN public.tournament_registrations r ON r.id=c.registration_id
   WHERE i.club_id=p_club_id AND c.committed_at<p_to AND (r.confirmed_at IS NULL OR r.confirmed_at>=p_to)),0));
$function$;

CREATE FUNCTION public.cashier_request_unallocated_bank_return_v2(p_intent_id uuid, p_request_id uuid, p_action text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END $function$;

CREATE FUNCTION private.v04_bank_payout_check_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE key uuid;m public.cashier_buyin_movements%ROWTYPE;ref private.v04_bank_out_refs_v1%ROWTYPE;
 q private.v04_bank_return_requests_v1%ROWTYPE;c private.v04_bank_return_completions_v1%ROWTYPE;
 i private.v04_intents_v1%ROWTYPE;f public.cashier_refund_requests%ROWTYPE;
BEGIN
 IF TG_TABLE_SCHEMA='public' THEN key:=NEW.id;ELSE key:=NEW.movement_id;END IF;
 SELECT * INTO m FROM public.cashier_buyin_movements WHERE id=key;
 SELECT * INTO ref FROM private.v04_bank_out_refs_v1 WHERE movement_id=key;
 IF NOT FOUND OR ref.club_id IS DISTINCT FROM m.club_id OR ref.amount IS DISTINCT FROM m.amount
 OR ref.actor_id IS DISTINCT FROM m.actor_id OR m.method<>'bank' OR m.direction<>'out' THEN
 RAISE EXCEPTION 'v04_bank_payout_reference_missing_or_mismatch' USING ERRCODE='23514';END IF;
 IF ref.kind='registration_refund' THEN
  SELECT * INTO f FROM public.cashier_refund_requests WHERE id=ref.object_id;
  IF NOT FOUND OR f.status<>'paid' OR f.club_id IS DISTINCT FROM m.club_id OR m.purpose<>'refund'
  OR m.refund_id IS DISTINCT FROM f.id OR m.registration_id IS DISTINCT FROM f.registration_id
  OR m.tournament_id IS DISTINCT FROM f.tournament_id OR f.paid_by IS DISTINCT FROM ref.actor_id
  OR f.bank_reference IS DISTINCT FROM ref.bank_reference OR f.evidence IS DISTINCT FROM ref.evidence
  OR m.amount>f.amount THEN RAISE EXCEPTION 'v04_legacy_bank_refund_binding_violation' USING ERRCODE='23514';END IF;
 ELSE
  SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE id=ref.object_id;
  SELECT * INTO c FROM private.v04_bank_return_completions_v1 WHERE request_id=q.id;
  SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
  IF c.movement_id IS DISTINCT FROM m.id OR c.bank_reference IS DISTINCT FROM ref.bank_reference
  OR c.evidence IS DISTINCT FROM ref.evidence OR c.paid_by IS DISTINCT FROM ref.actor_id
  OR q.club_id IS DISTINCT FROM m.club_id OR q.amount IS DISTINCT FROM m.amount
  OR m.v04_intent_id IS DISTINCT FROM q.intent_id OR m.tournament_id IS DISTINCT FROM i.tournament_id
  OR m.purpose<>'buyin_deposit_return_v2'
  OR (SELECT coalesce(sum(s.amount),0) FROM private.v04_bank_return_sources_v1 s WHERE s.request_id=q.id)<>m.amount
  OR EXISTS(SELECT 1 FROM private.v04_bank_return_sources_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
   WHERE s.request_id=q.id AND (src.v04_intent_id IS DISTINCT FROM q.intent_id OR src.club_id IS DISTINCT FROM q.club_id
    OR src.method<>'bank' OR src.direction<>'in' OR src.purpose<>'buyin_deposit_v2'
    OR coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=src.id),0)
      +coalesce((SELECT sum(x.amount) FROM private.v04_bank_return_sources_v1 x JOIN private.v04_bank_return_completions_v1 done ON done.request_id=x.request_id
       WHERE x.source_movement_id=src.id),0)>src.amount)) THEN
   RAISE EXCEPTION 'v04_bank_return_payment_conservation_violation' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NULL;
END $function$;

CREATE FUNCTION public.cashier_complete_unallocated_bank_return_v2(p_bank_return_request_id uuid, p_bank_reference text, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();q private.v04_bank_return_requests_v1%ROWTYPE;
 i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;done private.v04_bank_return_completions_v1%ROWTYPE;
 movement uuid;balance bigint;reference text:=btrim(coalesce(p_bank_reference,''));proof text:=btrim(coalesce(p_evidence,''));
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF length(reference)<4 OR length(proof)<8 THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE id=p_bank_return_request_id;
 IF NOT FOUND OR NOT public.is_club_cashier(actor,q.club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 -- Shared by the legacy refund writer: reference lock ALWAYS precedes tour locks.
 PERFORM pg_advisory_xact_lock(hashtextextended('v04-bank-out:'||q.club_id::text||':'||reference,0));
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id;
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=q.intent_id FOR UPDATE;
 SELECT * INTO q FROM private.v04_bank_return_requests_v1 WHERE id=p_bank_return_request_id FOR UPDATE;
 IF NOT public.is_club_cashier(actor,q.club_id) OR q.club_id IS DISTINCT FROM i.club_id OR t.club_id IS DISTINCT FROM i.club_id THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO done FROM private.v04_bank_return_completions_v1 WHERE request_id=q.id;
 IF FOUND THEN
  IF done.bank_reference<>reference OR done.evidence<>proof THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_bank_return_review_receipt_v1(i.id)||jsonb_build_object('replayed',true);
 END IF;
 IF EXISTS(SELECT 1 FROM private.v04_bank_out_refs_v1 WHERE club_id=q.club_id AND bank_reference=reference)
 OR EXISTS(SELECT 1 FROM public.cashier_refund_requests f JOIN public.cashier_buyin_movements m ON m.refund_id=f.id
  WHERE f.club_id=q.club_id AND f.status='paid' AND f.bank_reference=reference AND m.method='bank' AND m.direction='out' AND m.purpose='refund') THEN
 RETURN jsonb_build_object('ok',false,'error','bank_reference_already_used');END IF;
 IF EXISTS(SELECT 1 FROM private.v04_bank_return_sources_v1 s JOIN public.cashier_buyin_movements src ON src.id=s.source_movement_id
  LEFT JOIN public.bank_transactions b ON b.id=s.bank_transaction_id WHERE s.request_id=q.id AND
  (src.bank_transaction_id IS DISTINCT FROM s.bank_transaction_id OR src.v04_intent_id IS DISTINCT FROM i.id
   OR b.provider IS DISTINCT FROM 'sepay' OR b.transfer_type IS DISTINCT FROM 'in' OR b.club_id IS DISTINCT FROM i.club_id
   OR b.amount IS DISTINCT FROM src.amount OR b.api_verified_at IS DISTINCT FROM s.verified_at
   OR s.amount+coalesce((SELECT sum(a.amount) FROM private.v04_allocations_v1 a WHERE a.movement_id=src.id),0)>src.amount)) THEN
 RETURN jsonb_build_object('ok',false,'error','bank_receipt_requires_review');END IF;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,v04_intent_id,direction,method,purpose,
  amount,applied_amount,actor_id,idempotency_key,reason)
 VALUES(i.club_id,i.tournament_id,i.id,'out','bank','buyin_deposit_return_v2',q.amount,0,actor,'v04returnbank:'||q.id::text,q.reason)
 RETURNING id INTO movement;
 INSERT INTO private.v04_bank_out_refs_v1 VALUES(q.club_id,reference,'intent_return',q.id,movement,q.amount,actor,proof);
 INSERT INTO private.v04_bank_return_completions_v1(request_id,movement_id,bank_reference,evidence,paid_by)
 VALUES(q.id,movement,reference,proof,actor);
 IF NOT EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id) THEN
  SELECT coalesce(sum(CASE WHEN purpose='buyin_deposit_v2' THEN amount ELSE -amount END),0) INTO balance
  FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id AND purpose IN('buyin_deposit_v2','buyin_deposit_return_v2');
  UPDATE private.v04_intents_v1 SET status=CASE WHEN balance=0 THEN 'cancelled' ELSE 'needs_review' END WHERE id=i.id;
 END IF;
 RETURN private.v04_bank_return_review_receipt_v1(i.id)||jsonb_build_object('replayed',false);
END $function$;

CREATE OR REPLACE FUNCTION public.cashier_shift_summary_v1(p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_shift public.cashier_till_shifts%ROWTYPE; v_totals jsonb; v_net bigint;
BEGIN
  SELECT * INTO v_shift FROM public.cashier_till_shifts WHERE id=p_shift_id;
  IF NOT FOUND OR v_actor IS NULL OR NOT public.is_club_cashier(v_actor,v_shift.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT jsonb_build_object(
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'dealer_pt_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='dealer_pt_wage'),0),
    'club_expense_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='club_expense'),0),
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_adjustments',coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END)
      FILTER (WHERE purpose='drawer_adjustment'),0),
    'movement_count',count(*)) INTO v_totals
  FROM public.cashier_buyin_movements m
  WHERE m.club_id=v_shift.club_id AND (
    (m.method='cash' AND m.shift_id=v_shift.id)
    OR (m.method='bank' AND m.created_at>=v_shift.opened_at
      AND (v_shift.closed_at IS NULL OR m.created_at<v_shift.closed_at))
  );
  SELECT coalesce(sum(CASE WHEN direction='in' THEN amount ELSE -amount END),0) INTO v_net FROM public.cashier_buyin_movements WHERE shift_id=v_shift.id AND method='cash';
  RETURN jsonb_build_object('ok',true,'shift_id',v_shift.id,'club_id',v_shift.club_id,
    'opened_at',v_shift.opened_at,'closed_at',v_shift.closed_at,
    'opening_cash',v_shift.opening_cash,'expected_cash',CASE WHEN v_shift.closed_at IS NULL THEN v_shift.opening_cash+v_net ELSE v_shift.expected_cash END,
    'counted_cash',v_shift.counted_cash,'variance_cash',v_shift.variance_cash,
    'totals',v_totals,'v04_funding',private.v04_funding_summary_v1(v_shift.club_id,v_shift.opened_at,coalesce(v_shift.closed_at,statement_timestamp()),v_shift.id));
END $function$;
REVOKE ALL ON FUNCTION private.v04_cash_return_conservation_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_return_unallocated_cash_v2(uuid, bigint, uuid, text, text, text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_return_unallocated_cash_v2(uuid, bigint, uuid, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION private.v04_bank_return_review_receipt_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_get_unallocated_bank_return_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_get_unallocated_bank_return_v2(uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.v04_bank_return_review_check_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.v04_funding_summary_v1(uuid, timestamp with time zone, timestamp with time zone, uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_request_unallocated_bank_return_v2(uuid, uuid, text, text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_request_unallocated_bank_return_v2(uuid, uuid, text, text) TO authenticated;
REVOKE ALL ON FUNCTION private.v04_bank_payout_check_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_complete_unallocated_bank_return_v2(uuid, text, text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_complete_unallocated_bank_return_v2(uuid, text, text) TO authenticated;
CREATE CONSTRAINT TRIGGER v04_cash_return_fact_v1 AFTER INSERT ON public.cashier_buyin_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.purpose='buyin_deposit_return_v2' AND NEW.method='cash')
 EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_cash_return_request_check_v1 AFTER INSERT ON private.v04_cash_return_requests_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_cash_return_split_check_v1 AFTER INSERT ON private.v04_cash_return_splits_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_bank_return_request_check_v1 AFTER INSERT ON private.v04_bank_return_requests_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_return_review_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_return_source_check_v1 AFTER INSERT ON private.v04_bank_return_sources_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_return_review_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_outgoing_fact_v1 AFTER INSERT ON public.cashier_buyin_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.method='bank' AND NEW.direction='out' AND NEW.purpose IN('refund','buyin_deposit_return_v2'))
 EXECUTE FUNCTION private.v04_bank_payout_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_out_reference_check_v1 AFTER INSERT ON private.v04_bank_out_refs_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_payout_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_completion_check_v1 AFTER INSERT ON private.v04_bank_return_completions_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_payout_check_v1();
DO $catalog$
DECLARE item record; checks jsonb;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.cashier_complete_refund_v1(uuid, bigint, bigint, text, text)','c0e9e3ef785dd2c72c54829c51022a2c','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_request_refund_v1(uuid, text)','651165590cef5ba3ac3b9cae0e4b1e6e','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_cashflow_range_v1(uuid, timestamp with time zone, timestamp with time zone)','230b689f4d7a393e90777fe77daf1c47','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_intent_receipt_v1(uuid)','34ceb645885914eb1130de5687b474c4','{postgres=X/postgres}',false),
  ('private.v04_conservation_v1()','7161f66d0b14f34b74b32a6998557b95','{postgres=X/postgres}',true),
  ('private.v04_cash_return_conservation_v1()','3484c45a088a3cd3598bce4d25abdbaa','{postgres=X/postgres}',true),
  ('public.cashier_return_unallocated_cash_v2(uuid, bigint, uuid, text, text, text)','a1e44e87f3fe376eb31072c71343c56d','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_return_review_receipt_v1(uuid)','179245dd5adf06ba7d0ee48eb19c2d57','{postgres=X/postgres}',false),
  ('public.cashier_get_unallocated_bank_return_v2(uuid)','a130d94a77c9eb2919d471fa41ec5c7c','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_return_review_check_v1()','e8ba649133ef218cc36d5422553f6f66','{postgres=X/postgres}',true),
  ('private.v04_funding_summary_v1(uuid, timestamp with time zone, timestamp with time zone, uuid)','d4e4e396980160915f899aedf502b88a','{postgres=X/postgres}',false),
  ('public.cashier_request_unallocated_bank_return_v2(uuid, uuid, text, text)','b64ce1c9c7cf9a7a0e46386f26115ed5','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('private.v04_bank_payout_check_v1()','1a5db585706b9a935aa04335274c7495','{postgres=X/postgres}',true),
  ('public.cashier_complete_unallocated_bank_return_v2(uuid, text, text)','38297f09cbdeea4ed558428b7f5c216f','{postgres=X/postgres,authenticated=X/postgres}',true),
  ('public.cashier_shift_summary_v1(uuid)','3d4851fc90b5db7ef244a5795b68e654','{postgres=X/postgres,authenticated=X/postgres}',true)
 ) AS expected(sig,digest,permissions,definer) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(item.sig)
   AND p.proowner='postgres'::regrole AND p.prosecdef=item.definer AND p.proacl::text=item.permissions
   AND md5(pg_get_functiondef(p.oid))=item.digest)
  THEN RAISE EXCEPTION 'v04_returns_catalog_drift %',item.sig; END IF;
 END LOOP;
 SELECT jsonb_object_agg(conname,md5(pg_get_constraintdef(oid))) INTO checks
 FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass;
 IF checks IS DISTINCT FROM $expected${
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
  "cashier_buyin_movements_purpose_check": "856166ada5b8fbc6e64de674fa4d98ad",
  "cashier_movement_shape": "281d960dc067a9eb4b8e1ee8da1e0ecd",
  "v04_cash_return_fact_v1": "aac6dc9e89c94dfced18fa2e02f5e5bc",
  "v04_bank_outgoing_fact_v1": "aac6dc9e89c94dfced18fa2e02f5e5bc",
  "cashier_buyin_movements_dealer_pt_wage_payment_id_fkey": "f4ace41ef8f484c54abcd93d7d66ba00",
  "cashier_pt_source_shape": "ce0d14739bfbdea4f641fdedf7ac6337"
}$expected$::jsonb
 OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND NOT convalidated)
 THEN RAISE EXCEPTION 'v04_returns_movement_drift'; END IF;
END $catalog$;
DO $tables$
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN (
  'private.v04_cash_return_requests_v1'::regclass,
  'private.v04_cash_return_splits_v1'::regclass,
  'private.v04_bank_return_requests_v1'::regclass,
  'private.v04_bank_return_sources_v1'::regclass,
  'private.v04_bank_out_refs_v1'::regclass,
  'private.v04_bank_return_completions_v1'::regclass)
  AND relowner='postgres'::regrole AND relrowsecurity)<>6
 THEN RAISE EXCEPTION 'v04_returns_table_drift'; END IF;
END $tables$;
COMMIT;
