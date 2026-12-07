-- WIP V04 cash flow and deposit balances. UI/returns/source fences unqualified.
-- Flow fields use the requested range/shift; balance fields are CLUB-wide at end.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regclass('private.v04_allocations_v1') IS NULL
 OR to_regprocedure('private.v04_funding_summary_v1(uuid,timestamptz,timestamptz,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'v04_funding_summary_namespace_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_shift_summary_v1(uuid)'::regprocedure),chr(13),''))<>'ad021d45ad8b85ae145675e567cba18f' THEN RAISE EXCEPTION 'v04_funding_summary_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_cashflow_range_v1(uuid,timestamp with time zone,timestamp with time zone)'::regprocedure),chr(13),''))<>'df88ce23a1ea0e832402e0fe51867375' THEN RAISE EXCEPTION 'v04_funding_summary_parent_drift';END IF;
END $parent$;
CREATE FUNCTION private.v04_funding_summary_v1(p_club_id uuid,p_from timestamptz,p_to timestamptz,p_shift_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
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
 )
 SELECT jsonb_build_object('flow_scope',CASE WHEN p_shift_id IS NULL THEN 'club_range' ELSE 'shift' END,
  'balance_scope','club','as_of',p_to,
  'received_cash_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='cash'),0),
  'received_bank_in_period',coalesce((SELECT sum(amount) FROM receipts WHERE is_flow AND method='bank'),0),
  'applied_in_period',coalesce((SELECT sum(amount) FROM applied WHERE is_flow),0),
  'refunded_cash_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='cash'),0),
  'refunded_bank_in_period',coalesce((SELECT sum(amount) FROM returned WHERE is_flow AND method='bank'),0),
  'unapplied_cash_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='cash'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='cash'),0),
  'unapplied_bank_at_end',coalesce((SELECT sum(amount) FROM receipts WHERE method='bank'),0)-coalesce((SELECT sum(amount) FROM applied WHERE method='bank'),0),
  'applied_at_end',coalesce((SELECT sum(amount) FROM applied),0),
  'refunded_at_end',coalesce((SELECT sum(amount) FROM returned),0),
  'net_applied_at_end',coalesce((SELECT sum(amount) FROM applied),0)-coalesce((SELECT sum(amount) FROM returned),0),
  'paid_waiting_at_end',coalesce((SELECT sum(c.total_pay-coalesce((SELECT sum(x.amount) FROM returned x WHERE x.registration_id=c.registration_id),0))
   FROM private.v04_commits_v1 c JOIN private.v04_intents_v1 i ON i.id=c.intent_id
    JOIN public.tournament_registrations r ON r.id=c.registration_id
   WHERE i.club_id=p_club_id AND c.committed_at<p_to AND (r.confirmed_at IS NULL OR r.confirmed_at>=p_to)),0));
$$;
REVOKE ALL ON FUNCTION private.v04_funding_summary_v1(uuid,timestamptz,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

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
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='refund'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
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
    'cash_out',coalesce(sum(amount) FILTER (WHERE method='cash' AND direction='out' AND purpose='refund'),0),
    'bank_in',coalesce(sum(amount) FILTER (WHERE method='bank' AND direction='in' AND purpose IN('buyin','buyin_deposit_v2')),0),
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
    'drawer_adjustments',v_adjustments,'v04_funding',private.v04_funding_summary_v1(p_club_id,p_from,p_to,NULL));
END $function$
;
COMMIT;
