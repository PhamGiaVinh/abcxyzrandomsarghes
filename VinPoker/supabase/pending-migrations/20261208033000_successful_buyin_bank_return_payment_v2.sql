-- WIP explicit manual BANK payout acknowledgements, not an external transfer API.
-- Review, original receipt, outgoing fact and reference are committed together.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regclass('private.v04_bank_out_refs_v1') IS NOT NULL
 OR to_regclass('private.v04_bank_return_completions_v1') IS NOT NULL
 OR to_regprocedure('private.v04_bank_payout_check_v1()') IS NOT NULL
 OR to_regprocedure('public.cashier_complete_unallocated_bank_return_v2(uuid,text,text)') IS NOT NULL THEN RAISE EXCEPTION 'v04_bank_payment_namespace_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_complete_refund_v1(uuid,bigint,bigint,text,text)'::regprocedure),chr(13),''))<>'87bd24c9634fd17f21f3f3a174263624' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_bank_return_review_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'a4b8a72232c2fb9d29873b1673fd73e4' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_conservation_v1()'::regprocedure),chr(13),''))<>'15df20aff00e441818ee2d7c5d149391' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('private.v04_funding_summary_v1(uuid,timestamptz,timestamptz,uuid)'::regprocedure),chr(13),''))<>'63c24d1d6376898be2395cacb774128e' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_shift_summary_v1(uuid)'::regprocedure),chr(13),''))<>'9af3aba1dde4101c3ca642826190efad' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_cashflow_range_v1(uuid,timestamptz,timestamptz)'::regprocedure),chr(13),''))<>'55f3beab6f09cf0e7589c66253b7eb7d' THEN RAISE EXCEPTION 'v04_bank_payment_parent_drift';END IF;
 IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid='public.cashier_buyin_movements'::regclass AND conname='cashier_movement_shape') IS DISTINCT FROM '5f3bb5498ca57939c487e1f690152c52'
 OR (SELECT md5(pg_get_triggerdef(oid)) FROM pg_trigger WHERE tgrelid='public.cashier_buyin_movements'::regclass AND tgname='v04_cash_return_fact_v1') IS DISTINCT FROM 'aa5e18cf20d6804b35c7122e330f6f72' THEN RAISE EXCEPTION 'v04_bank_payment_shape_parent_drift';END IF;
END $parent$;
ALTER TABLE public.cashier_buyin_movements DROP CONSTRAINT cashier_movement_shape;
ALTER TABLE public.cashier_buyin_movements ADD CONSTRAINT cashier_movement_shape CHECK(
 (v04_intent_id IS NULL AND (
  (purpose='drawer_adjustment' AND method='cash' AND shift_id IS NOT NULL AND registration_id IS NULL AND bank_transaction_id IS NULL)
  OR(purpose='buyin' AND direction='in' AND registration_id IS NOT NULL AND refund_id IS NULL AND
   ((method='cash' AND shift_id IS NOT NULL AND bank_transaction_id IS NULL) OR(method='bank' AND bank_transaction_id IS NOT NULL AND shift_id IS NULL)))
  OR(purpose='refund' AND direction='out' AND registration_id IS NOT NULL AND refund_id IS NOT NULL AND bank_transaction_id IS NULL AND
   ((method='cash' AND shift_id IS NOT NULL) OR(method='bank' AND shift_id IS NULL)))
 )) OR(purpose='buyin_deposit_v2' AND direction='in' AND v04_intent_id IS NOT NULL AND registration_id IS NULL
  AND refund_id IS NULL AND applied_amount=0 AND ((method='cash' AND shift_id IS NOT NULL AND bank_transaction_id IS NULL)
   OR(method='bank' AND shift_id IS NULL AND bank_transaction_id IS NOT NULL)))
 OR(purpose='buyin_deposit_return_v2' AND direction='out' AND v04_intent_id IS NOT NULL
  AND registration_id IS NULL AND refund_id IS NULL AND bank_transaction_id IS NULL AND applied_amount=0
  AND ((method='cash' AND shift_id IS NOT NULL) OR(method='bank' AND shift_id IS NULL)))
);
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

CREATE FUNCTION private.v04_bank_payout_check_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END $$;
-- Cash returns retain their original checks; bank payouts get equally strong checks.
DROP TRIGGER v04_cash_return_fact_v1 ON public.cashier_buyin_movements;
CREATE CONSTRAINT TRIGGER v04_cash_return_fact_v1 AFTER INSERT ON public.cashier_buyin_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.purpose='buyin_deposit_return_v2' AND NEW.method='cash')
 EXECUTE FUNCTION private.v04_cash_return_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_bank_outgoing_fact_v1 AFTER INSERT ON public.cashier_buyin_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(NEW.method='bank' AND NEW.direction='out' AND NEW.purpose IN('refund','buyin_deposit_return_v2'))
 EXECUTE FUNCTION private.v04_bank_payout_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_out_reference_check_v1 AFTER INSERT ON private.v04_bank_out_refs_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_payout_check_v1();
CREATE CONSTRAINT TRIGGER v04_bank_completion_check_v1 AFTER INSERT ON private.v04_bank_return_completions_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_bank_payout_check_v1();

CREATE FUNCTION public.cashier_complete_unallocated_bank_return_v2(p_bank_return_request_id uuid,p_bank_reference text,p_evidence text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END $$;
REVOKE ALL ON FUNCTION private.v04_bank_payout_check_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.cashier_complete_unallocated_bank_return_v2(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_complete_unallocated_bank_return_v2(uuid,text,text) TO authenticated;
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
    AND e.status NOT IN ('busted','registered','cancelled'))
    OR EXISTS(SELECT 1 FROM public.tournament_seats s JOIN public.tournament_entries e ON e.id=s.entry_id
      WHERE e.registration_id=v_reg.id AND (s.is_active OR s.chip_count<>0)) THEN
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
  RETURN jsonb_build_object('ok',true,'refund_id',v_ref.id,'amount',v_ref.amount);
END $function$
;

CREATE OR REPLACE FUNCTION private.v04_bank_return_review_receipt_v1(p_intent_id uuid)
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
$function$
;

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
END $function$
;

CREATE OR REPLACE FUNCTION private.v04_funding_summary_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_shift_id uuid)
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
$function$
;

CREATE OR REPLACE FUNCTION public.cashier_shift_summary_v1(p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_shift public.cashier_till_shifts%ROWTYPE; v_totals jsonb;
BEGIN
  SELECT * INTO v_shift FROM public.cashier_till_shifts WHERE id=p_shift_id;
  IF NOT FOUND OR v_actor IS NULL OR NOT public.is_club_cashier(v_actor,v_shift.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT jsonb_build_object(
    'cash_in',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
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
  RETURN jsonb_build_object('ok',true,'shift_id',v_shift.id,'club_id',v_shift.club_id,
    'opened_at',v_shift.opened_at,'closed_at',v_shift.closed_at,
    'opening_cash',v_shift.opening_cash,'expected_cash',v_shift.expected_cash,
    'counted_cash',v_shift.counted_cash,'variance_cash',v_shift.variance_cash,
    'totals',v_totals,'v04_funding',private.v04_funding_summary_v1(v_shift.club_id,v_shift.opened_at,coalesce(v_shift.closed_at,statement_timestamp()),v_shift.id));
END $function$
;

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
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
    'bank_out',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='out' AND purpose IN('refund','buyin_deposit_return_v2')),0),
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
    'drawer_adjustments',v_adjustments,'v04_funding',private.v04_funding_summary_v1(p_club_id,p_from,p_to,NULL));
END $function$
;
COMMIT;
