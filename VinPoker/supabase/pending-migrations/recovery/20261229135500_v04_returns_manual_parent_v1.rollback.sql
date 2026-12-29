-- Only before use or downstream migrations.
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
LOCK TABLE private.v04_cash_return_requests_v1,
 private.v04_cash_return_splits_v1,
 private.v04_bank_return_requests_v1,
 private.v04_bank_return_sources_v1,
 private.v04_bank_out_refs_v1,
 private.v04_bank_return_completions_v1 IN ACCESS EXCLUSIVE MODE;
DO $unused$
BEGIN
 IF EXISTS (SELECT FROM private.v04_cash_return_requests_v1)
 OR EXISTS (SELECT FROM private.v04_cash_return_splits_v1)
 OR EXISTS (SELECT FROM private.v04_bank_return_requests_v1)
 OR EXISTS (SELECT FROM private.v04_bank_return_sources_v1)
 OR EXISTS (SELECT FROM private.v04_bank_out_refs_v1)
 OR EXISTS (SELECT FROM private.v04_bank_return_completions_v1)
 THEN RAISE EXCEPTION 'v04_returns_history_present'; END IF;
END $unused$;
DROP TRIGGER v04_cash_return_fact_v1 ON public.cashier_buyin_movements;
DROP TRIGGER v04_bank_outgoing_fact_v1 ON public.cashier_buyin_movements;

CREATE OR REPLACE FUNCTION public.cashier_complete_refund_v1(p_refund_id uuid, p_cash_amount bigint, p_bank_amount bigint, p_bank_reference text, p_evidence text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_ref public.cashier_refund_requests%ROWTYPE;
  v_reg public.tournament_registrations%ROWTYPE; v_tour public.tournaments%ROWTYPE;
  v_shift uuid; v_paid bigint;
BEGIN
  IF v_actor IS NULL OR p_cash_amount IS NULL OR p_bank_amount IS NULL
    OR p_cash_amount<0 OR p_bank_amount<0 OR length(btrim(coalesce(p_evidence,'')))<8 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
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
  -- Role changes may commit while registration/tournament locks are pending.
  IF NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF v_ref.club_id IS DISTINCT FROM v_tour.club_id
    OR v_reg.club_id IS DISTINCT FROM v_ref.club_id
    OR v_reg.tournament_id IS DISTINCT FROM v_ref.tournament_id THEN
    RETURN jsonb_build_object('ok',false,'error','refund_scope_mismatch'); END IF;
  IF v_reg.status NOT IN ('pending','confirmed') OR v_tour.status IN ('completed','cancelled')
    OR public.is_tournament_registration_closed(v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=v_tour.id)
    OR EXISTS(SELECT 1 FROM public.tournament_prize_payments WHERE tournament_id=v_tour.id) THEN
    RETURN jsonb_build_object('ok',false,'error','refund_window_closed'); END IF;
  SELECT coalesce(sum(applied_amount),0) INTO v_paid FROM public.cashier_buyin_movements
    WHERE registration_id=v_reg.id AND purpose='buyin' AND direction='in';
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
  IF p_cash_amount>0 THEN
    SELECT id INTO v_shift FROM public.cashier_till_shifts WHERE club_id=v_ref.club_id
      AND closed_at IS NULL FOR UPDATE;
    IF v_shift IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open'); END IF;
  -- Role changes may commit while registration/tournament locks are pending.
  IF NOT public.is_club_cashier(v_actor,v_ref.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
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
      p_bank_amount,p_bank_amount,v_actor,'refund:bank:'||v_ref.id::text,btrim(p_bank_reference));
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
  -- Persistence/trigger waits must not return a proof under withdrawn rights.
  -- The exception block rolls back this function's writes before denial.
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
  SELECT coalesce(sum(applied_amount),0) INTO v_paid FROM public.cashier_buyin_movements
    WHERE registration_id=v_reg.id AND purpose='buyin' AND direction='in';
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
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose='buyin'),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='refund'),0),
    'dealer_pt_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='dealer_pt_wage'),0),
    'club_expense_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='club_expense'),0),
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose='refund'),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0))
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
    'drawer_adjustments',v_adjustments);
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
 'received',f.received,'applied',coalesce(c.total_pay,0),'unallocated',f.received-coalesce(c.total_pay,0),
 'registration_id',c.registration_id,'free_rake_awarded',coalesce(c.free_rake_awarded,false),
 'admission_state',CASE WHEN c.intent_id IS NULL THEN 'not_committed' ELSE 'committed' END)
 FROM private.v04_intents_v1 i LEFT JOIN private.v04_commits_v1 c ON c.intent_id=i.id
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) received FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in') f WHERE i.id=p_intent_id;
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
   OR m.direction<>'in' OR a.amount>m.amount)) THEN
 RAISE EXCEPTION 'v04_allocation_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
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
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose='buyin'),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='refund'),0),
    'dealer_pt_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='dealer_pt_wage'),0),
    'club_expense_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='club_expense'),0),
    'prize_cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='prize_payout'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose='refund'),0),
    'unallocated_bank',coalesce(sum(amount-applied_amount) FILTER (WHERE method='bank' AND direction='in' AND purpose='buyin'),0),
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
    'totals',v_totals);
END $function$;
DROP TABLE private.v04_bank_return_completions_v1,
 private.v04_bank_out_refs_v1,
 private.v04_bank_return_sources_v1,
 private.v04_bank_return_requests_v1,
 private.v04_cash_return_splits_v1,
 private.v04_cash_return_requests_v1 RESTRICT;
DROP FUNCTION private.v04_cash_return_conservation_v1(),
 public.cashier_return_unallocated_cash_v2(uuid, bigint, uuid, text, text, text),
 private.v04_bank_return_review_receipt_v1(uuid),
 public.cashier_get_unallocated_bank_return_v2(uuid),
 private.v04_bank_return_review_check_v1(),
 private.v04_funding_summary_v1(uuid, timestamp with time zone, timestamp with time zone, uuid),
 public.cashier_request_unallocated_bank_return_v2(uuid, uuid, text, text),
 private.v04_bank_payout_check_v1(),
 public.cashier_complete_unallocated_bank_return_v2(uuid, text, text) RESTRICT;
ALTER TABLE public.cashier_buyin_movements
 DROP CONSTRAINT cashier_movement_shape, DROP CONSTRAINT cashier_buyin_movements_purpose_check;
ALTER TABLE public.cashier_buyin_movements
 ADD CONSTRAINT cashier_buyin_movements_purpose_check CHECK (((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text, 'prize_payout'::text, 'dealer_pt_wage'::text, 'club_expense'::text])) OR (purpose = 'buyin_deposit_v2'::text))),
 ADD CONSTRAINT cashier_movement_shape CHECK ((((v04_intent_id IS NULL) AND (((((purpose = ANY (ARRAY['buyin'::text, 'refund'::text, 'drawer_adjustment'::text])) AND (prize_payment_id IS NULL) AND (((purpose = 'drawer_adjustment'::text) AND (method = 'cash'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (bank_transaction_id IS NULL)) OR ((purpose = 'buyin'::text) AND (direction = 'in'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (bank_transaction_id IS NOT NULL) AND (shift_id IS NULL)))) OR ((purpose = 'refund'::text) AND (direction = 'out'::text) AND (registration_id IS NOT NULL) AND (refund_id IS NOT NULL) AND (bank_transaction_id IS NULL) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL)))))) OR ((purpose = 'prize_payout'::text) AND (prize_payment_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (applied_amount = amount))) AND (manual_bank_receipt_id IS NULL)) OR ((manual_bank_receipt_id IS NOT NULL) AND (purpose = 'buyin'::text) AND (direction = 'in'::text) AND (method = 'bank'::text) AND (registration_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (refund_id IS NULL) AND (shift_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL)) OR ((purpose = 'dealer_pt_wage'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NOT NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)) OR ((purpose = 'club_expense'::text) AND (method = 'cash'::text) AND (direction = 'out'::text) AND (shift_id IS NOT NULL) AND (club_expense_cash_receipt_id IS NOT NULL) AND (dealer_pt_wage_payment_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (tournament_id IS NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (bank_transaction_id IS NULL) AND (prize_payment_id IS NULL) AND (applied_amount = amount)))) OR ((dealer_pt_wage_payment_id IS NULL) AND (club_expense_cash_receipt_id IS NULL) AND (manual_bank_receipt_id IS NULL) AND (prize_payment_id IS NULL) AND ((purpose = 'buyin_deposit_v2'::text) AND (direction = 'in'::text) AND (v04_intent_id IS NOT NULL) AND (registration_id IS NULL) AND (refund_id IS NULL) AND (applied_amount = 0) AND (((method = 'cash'::text) AND (shift_id IS NOT NULL) AND (bank_transaction_id IS NULL)) OR ((method = 'bank'::text) AND (shift_id IS NULL) AND (bank_transaction_id IS NOT NULL)))))));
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
COMMIT;
