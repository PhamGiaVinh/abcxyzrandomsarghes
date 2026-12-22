-- Rebased on exact canonical112 core; preserve shared cash-command cancellation and actor identity.
-- WIP V04 paid totals: no production activation, remaining readers still incomplete.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regclass('private.v04_allocations_v1') IS NULL
 OR to_regprocedure('private.v04_registration_paid_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'v04_paid_parent_missing';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_paid_registration_guard_v1()'::regprocedure),chr(13),''))<>'8d3e54ad9e74157ca30557c7754d1979' THEN RAISE EXCEPTION 'v04_paid_parent_drift: cashier_paid_registration_guard_v1()';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure),chr(13),''))<>'90110a5cb29cf6bcdcaf7fd3f89b5ae4' THEN RAISE EXCEPTION 'v04_paid_parent_drift: cashier_record_cash_buyin_v1(uuid,bigint,uuid)';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure),chr(13),''))<>'c317ad63daac351d4a54de10b5da23f6' THEN RAISE EXCEPTION 'v04_paid_parent_drift: cashier_try_seat_paid_v1(uuid,uuid)';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure),chr(13),''))<>'25ae96f3423e89b39e563b710648f6a3' THEN RAISE EXCEPTION 'v04_retry_parent_drift';END IF;
END $parent$;
CREATE FUNCTION private.v04_registration_paid_v1(p_registration_id uuid) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE legacy bigint;allocated bigint;expected bigint;
BEGIN
 SELECT coalesce(sum(m.applied_amount),0) INTO legacy FROM public.cashier_buyin_movements m
 WHERE m.registration_id=p_registration_id AND m.purpose='buyin' AND m.direction='in';
 SELECT c.total_pay INTO expected FROM private.v04_commits_v1 c WHERE c.registration_id=p_registration_id;
 IF NOT FOUND THEN RETURN legacy;END IF;
 SELECT coalesce(sum(a.amount),0) INTO allocated FROM private.v04_allocations_v1 a
 JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE c.registration_id=p_registration_id;
 IF legacy<>0 OR allocated IS DISTINCT FROM expected THEN
 RAISE EXCEPTION 'v04_mixed_or_incomplete_payment_history' USING ERRCODE='23514';END IF;
 RETURN allocated;
END $$;
REVOKE ALL ON FUNCTION private.v04_registration_paid_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.cashier_paid_registration_guard_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_paid bigint; v_credit bigint;
BEGIN
  IF OLD.price_snapshot IS NULL THEN RETURN NEW; END IF;
  v_paid := private.v04_registration_paid_v1(OLD.id);
  SELECT coalesce(sum(t.target_credit_vnd),0) INTO v_credit
    FROM public.satellite_ticket_value_transfers t WHERE t.registration_id=OLD.id;
  IF NEW.total_pay IS DISTINCT FROM OLD.total_pay OR
     NEW.buy_in IS DISTINCT FROM OLD.buy_in OR
     NEW.reference_code IS DISTINCT FROM OLD.reference_code OR
     NEW.price_snapshot IS DISTINCT FROM OLD.price_snapshot THEN
    RAISE EXCEPTION 'Server-priced registration is immutable';
  END IF;
  IF OLD.price_snapshot->>'tender'='satellite_ticket' THEN
    IF v_paid<>0 OR v_credit NOT IN (0,OLD.total_pay) THEN
      RAISE EXCEPTION 'satellite_voucher_cash_or_credit_mismatch' USING ERRCODE='23514';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF OLD.status='pending' AND NEW.status='confirmed' THEN
        IF v_credit<>OLD.total_pay THEN
          RAISE EXCEPTION 'satellite_voucher_credit_missing' USING ERRCODE='23514'; END IF;
      ELSIF OLD.status='confirmed' AND NEW.status='cancelled' THEN
        IF NOT EXISTS (SELECT 1 FROM public.satellite_redemption_reversals x
          WHERE x.registration_id=OLD.id AND x.actor_id=auth.uid()
            AND x.request_id::text=
              pg_catalog.current_setting('app.satellite_reversal_request_id',true)) THEN
          RAISE EXCEPTION 'satellite_redemption_reversal_required' USING ERRCODE='23514';
        END IF;
      ELSE
        RAISE EXCEPTION 'satellite_redemption_reversal_required' USING ERRCODE='23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF v_credit<>0 THEN
    RAISE EXCEPTION 'satellite_voucher_mixed_tender' USING ERRCODE='23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status='pending' AND NEW.status='confirmed' THEN
      IF v_paid<OLD.total_pay THEN
        RAISE EXCEPTION 'Verified buy-in total is insufficient for confirmation'; END IF;
    ELSIF OLD.status IN ('pending','confirmed') AND NEW.status='cancelled' THEN
      IF v_paid>0 AND NOT EXISTS(SELECT 1 FROM public.cashier_refund_requests f
        WHERE f.registration_id=OLD.id AND f.status='paid') THEN
        RAISE EXCEPTION 'Paid registration requires Cashier refund'; END IF;
    ELSE
      RAISE EXCEPTION 'Invalid server-priced registration transition';
    END IF;
  END IF;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.cashier_record_cash_buyin_v1(p_registration_id uuid, p_amount bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid(); v_reg public.tournament_registrations%ROWTYPE;
  v_tour public.tournaments%ROWTYPE;
  v_shift uuid; v_paid bigint; v_prior public.cashier_buyin_movements%ROWTYPE;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR p_request_id IS NULL OR p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request');
  END IF;
  SELECT * INTO v_reg FROM public.tournament_registrations WHERE id=p_registration_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_club_cashier(v_actor,v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
  END IF;
  IF NOT public.cashier_tour_active_v1(v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','cashier_tour_disabled'); END IF;
  -- Preserve canonical112 shared request tombstone and actor-bound replay.
  v_result:=floor_private.cashier_cash_existing_intent_v1(v_actor,v_reg.club_id,v_reg.tournament_id,v_reg.id,p_amount,p_request_id);
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;
  SELECT * INTO v_prior FROM public.cashier_buyin_movements
    WHERE club_id=v_reg.club_id AND idempotency_key='cash:'||p_request_id::text;
  IF FOUND THEN
    IF v_prior.registration_id IS DISTINCT FROM v_reg.id OR v_prior.amount <> p_amount OR v_prior.actor_id IS DISTINCT FROM v_actor THEN
      RETURN jsonb_build_object('ok',false,'error','request_id_reused');
    END IF;
    RETURN jsonb_build_object('ok',true,'already_recorded',true,'movement_id',v_prior.id);
  END IF;
  IF v_reg.status <> 'pending' THEN RETURN jsonb_build_object('ok',false,'error','registration_not_pending'); END IF;
  IF v_reg.price_snapshot IS NULL OR
    (v_reg.price_snapshot->>'total_pay')::bigint IS DISTINCT FROM v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',false,'error','unverified_registration_price'); END IF;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;
  IF v_tour.club_id IS DISTINCT FROM v_reg.club_id THEN
    RETURN jsonb_build_object('ok',false,'error','registration_club_mismatch'); END IF;
  IF v_tour.status IN ('completed','cancelled') OR public.is_tournament_registration_closed(v_tour.id) THEN
    RETURN jsonb_build_object('ok',false,'error','registration_closed'); END IF;
  IF EXISTS(SELECT 1 FROM public.payment_settlements ps
    WHERE ps.tournament_registration_id=v_reg.id AND ps.outcome IN ('auto_confirmed','manual_confirmed')) THEN
    RETURN jsonb_build_object('ok',false,'error','legacy_payment_requires_review'); END IF;
  SELECT id INTO v_shift FROM public.cashier_till_shifts
    WHERE club_id=v_reg.club_id AND closed_at IS NULL FOR UPDATE;
  IF v_shift IS NULL THEN RETURN jsonb_build_object('ok',false,'error','shift_not_open'); END IF;
  -- Authority may change while waiting for the tournament or shared till row.
  IF NOT public.is_club_cashier(v_actor,v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  v_paid := private.v04_registration_paid_v1(v_reg.id);
  IF v_paid+p_amount > v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',false,'error','amount_exceeds_remaining','remaining',v_reg.total_pay-v_paid);
  END IF;
  INSERT INTO public.cashier_buyin_movements
    (club_id,tournament_id,registration_id,shift_id,direction,method,purpose,
     amount,applied_amount,actor_id,idempotency_key)
  VALUES(v_reg.club_id,v_reg.tournament_id,v_reg.id,v_shift,'in','cash','buyin',
    p_amount,p_amount,v_actor,'cash:'||p_request_id::text);
  IF v_paid+p_amount>=v_reg.total_pay THEN
    UPDATE public.tournament_registrations SET cashier_paid_at=coalesce(cashier_paid_at,now())
      WHERE id=v_reg.id; END IF;
  IF v_paid+p_amount<v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',true,'payment_state','partial',
      'received',v_paid+p_amount,'remaining',v_reg.total_pay-v_paid-p_amount);
  END IF;
  -- Cash is already in the drawer. Roll back only a failed seating attempt,
  -- not the movement recorded before this exception block.
  BEGIN
    v_result := public.cashier_try_seat_paid_v1(v_reg.id,v_actor);
  EXCEPTION WHEN OTHERS THEN
    UPDATE public.tournament_registrations SET cashier_seating_error='seating_exception'
      WHERE id=v_reg.id;
    RETURN jsonb_build_object('ok',true,'payment_state','paid',
      'seating_state','needs_review','reason','seating_exception');
  END;
  IF NOT coalesce((v_result->>'ok')::boolean,false) THEN
    RETURN jsonb_build_object('ok',true,'payment_state','paid','seating_state','needs_review',
      'reason',coalesce(v_result->>'error','seating_failed'));
  END IF;
  RETURN v_result;
END $function$
;

CREATE OR REPLACE FUNCTION public.cashier_try_seat_paid_v1(p_registration_id uuid, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_reg public.tournament_registrations%ROWTYPE;
  v_tour_club uuid;
  v_paid bigint;
  v_result jsonb;
  v_claims text;
BEGIN
  SELECT * INTO v_reg FROM public.tournament_registrations WHERE id = p_registration_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','registration_not_found'); END IF;
  SELECT club_id INTO v_tour_club FROM public.tournaments WHERE id=v_reg.tournament_id;
  IF v_reg.club_id IS DISTINCT FROM v_tour_club THEN
    RETURN jsonb_build_object('ok',false,'error','registration_club_mismatch'); END IF;
  IF NOT public.is_club_cashier(p_actor_id, v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
  END IF;
  IF NOT public.cashier_tour_active_v1(v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','cashier_tour_disabled'); END IF;
  v_paid := private.v04_registration_paid_v1(v_reg.id);
  IF v_paid < v_reg.total_pay THEN
    RETURN jsonb_build_object('ok',true,'payment_state','partial','received',v_paid,'remaining',v_reg.total_pay-v_paid);
  END IF;
  IF v_reg.status = 'confirmed' THEN
    RETURN jsonb_build_object('ok',true,'payment_state','paid','seating_state','seated','already_confirmed',true);
  END IF;
  IF v_reg.status <> 'pending' THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_registration_status');
  END IF;
  v_claims := current_setting('request.jwt.claims',true);
  BEGIN
    PERFORM set_config('request.jwt.claims',json_build_object('sub',p_actor_id::text)::text,true);
    IF v_reg.source_entry_id IS NULL THEN
      v_result := public.confirm_registration_and_assign_seat(v_reg.id,p_actor_id,'random_balanced');
    ELSE
      v_result := public.confirm_reentry_and_assign_seat(v_reg.id,p_actor_id,'random_balanced');
    END IF;
    PERFORM set_config('request.jwt.claims',coalesce(v_claims,''),true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims',coalesce(v_claims,''),true);
    RAISE;
  END;
  IF coalesce((v_result->>'ok')::boolean,false) THEN
    UPDATE public.tournament_registrations SET cashier_seating_error=NULL WHERE id=v_reg.id;
    -- Receipt trigger captures the notice without a network dependency.
    RETURN v_result || jsonb_build_object('payment_state','paid','seating_state','seated');
  END IF;
  IF v_result->>'error' IN ('no_table_available','no_seat_available') THEN
    UPDATE public.tournament_registrations SET cashier_seating_error=NULL WHERE id=v_reg.id;
    RETURN jsonb_build_object('ok',true,'payment_state','paid','seating_state','waiting');
  END IF;
  UPDATE public.tournament_registrations
    SET cashier_seating_error=coalesce(v_result->>'error','seating_failed') WHERE id=v_reg.id;
  RETURN jsonb_build_object('ok',false,'payment_state','paid','seating_state','needs_review',
    'error',coalesce(v_result->>'error','seating_failed'));
END $function$
;

CREATE OR REPLACE FUNCTION public.cashier_retry_paid_seating_v1(p_auto_confirm boolean DEFAULT false, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid; v_system_actor uuid; v_row record;
  v_attempted integer:=0; v_seated integer:=0; v_needs_review integer:=0; v_result jsonb;
BEGIN
  SELECT system_actor_id INTO v_system_actor FROM public.sepay_system_settings
    WHERE auto_confirm_enabled=true LIMIT 1;
  FOR v_row IN
    SELECT r.id,r.club_id FROM public.tournament_registrations r
    WHERE r.status='pending'
      AND (EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
        WHERE m.registration_id=r.id AND m.purpose='buyin')
        OR EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id))
      AND private.v04_registration_paid_v1(r.id)>=r.total_pay
      AND ((coalesce(p_auto_confirm,false) AND v_system_actor IS NOT NULL
        AND public.is_club_cashier(v_system_actor,r.club_id))
        OR EXISTS(SELECT 1 FROM public.cashier_buyin_movements cm
          WHERE ((cm.registration_id=r.id AND cm.purpose='buyin') OR
          (cm.purpose='buyin_deposit_v2' AND EXISTS(SELECT 1 FROM private.v04_allocations_v1 a
           JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id
           WHERE a.movement_id=cm.id AND c.registration_id=r.id))) AND cm.direction='in'
            AND cm.method='cash' AND public.is_club_cashier(cm.actor_id,r.club_id)))
      AND public.cashier_tour_active_v1(r.club_id)
    ORDER BY r.committed_at,r.id LIMIT least(greatest(coalesce(p_limit,100),1),500)
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    SELECT cm.actor_id INTO v_actor FROM public.cashier_buyin_movements cm
      WHERE ((cm.registration_id=v_row.id AND cm.purpose='buyin') OR
          (cm.purpose='buyin_deposit_v2' AND EXISTS(SELECT 1 FROM private.v04_allocations_v1 a
           JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id
           WHERE a.movement_id=cm.id AND c.registration_id=v_row.id))) AND cm.direction='in'
        AND cm.method='cash' AND public.is_club_cashier(cm.actor_id,v_row.club_id)
      ORDER BY cm.created_at DESC,cm.id DESC LIMIT 1;
    IF v_actor IS NULL THEN v_actor:=v_system_actor; END IF;
    v_attempted:=v_attempted+1;
    BEGIN
      v_result:=public.cashier_try_seat_paid_v1(v_row.id,v_actor);
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.tournament_registrations SET cashier_seating_error='seating_exception'
        WHERE id=v_row.id;
      v_result:=jsonb_build_object('ok',true,'seating_state','needs_review');
    END;
    IF NOT coalesce((v_result->>'ok')::boolean,false) THEN
      UPDATE public.tournament_registrations
        SET cashier_seating_error=coalesce(v_result->>'error','seating_failed')
        WHERE id=v_row.id;
      v_result:=v_result||jsonb_build_object('seating_state','needs_review');
    END IF;
    IF v_result->>'seating_state'='seated' THEN v_seated:=v_seated+1; END IF;
    IF v_result->>'seating_state'='needs_review' THEN v_needs_review:=v_needs_review+1; END IF;
  END LOOP;
  RETURN jsonb_build_object('ok',true,'attempted',v_attempted,'seated',v_seated,
    'needs_review',v_needs_review);
END $function$
;
COMMIT;
