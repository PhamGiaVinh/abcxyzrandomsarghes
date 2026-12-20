-- CRITICAL forward fix: canonical UTC serialization only for funding fingerprint timestamp fields.
-- Preserve all locked plans and original lifecycle evidence; exact legacy digest/semantics required.
-- Owner approval and isolated runtime/legacy/stale-source/rollback qualification required.
BEGIN;
DO $parents$ DECLARE p record;BEGIN
 FOR p IN SELECT * FROM(VALUES ('public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)','5b37eae653d280f1f36357ecfe34f23f'),
('public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)','54198a781c92807eba43b634b5c1607b'),
('public.satellite_lock_award_plan_v1(uuid,uuid,jsonb,text,uuid)','91aec56932888319079407c4eb0cff50'),
('public.op_tournament_activate_v1(uuid,uuid)','b90687e2bcc25dc87e1e65dd5fe4d053'))x(signature,digest)LOOP
  IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'satellite_funding_timezone_parent_drift: %',p.signature;END IF;
 END LOOP;
 IF to_regprocedure('private.satellite_funding_timestamp_v1(timestamp with time zone)')IS NOT NULL THEN RAISE EXCEPTION 'satellite_funding_timezone_helper_collision';END IF;
 IF to_regprocedure('private.satellite_source_funding_preview_legacy_v2(uuid,uuid,jsonb)')IS NOT NULL THEN RAISE EXCEPTION 'satellite_funding_timezone_helper_collision';END IF;
 IF to_regprocedure('private.satellite_funding_preview_legacy_hcm_v1(uuid,uuid,jsonb)')IS NOT NULL THEN RAISE EXCEPTION 'satellite_funding_timezone_helper_collision';END IF;
END $parents$;
CREATE FUNCTION private.satellite_funding_timestamp_v1(p_value timestamp with time zone)
RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path='' SET timezone='UTC' AS $$
 SELECT pg_catalog.to_jsonb(p_value)
$$;
CREATE OR REPLACE FUNCTION private.satellite_source_funding_preview_legacy_v2(p_source_tournament_id uuid, p_target_tournament_id uuid, p_awards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_preview jsonb;
  v_source public.tournaments%ROWTYPE;
  v_target public.tournaments%ROWTYPE;
  v_regs jsonb;
  v_movements jsonb;
  v_refunds jsonb;
  v_entries jsonb;
  v_unmatched jsonb;
  v_unmatched_count integer;
  v_late_unmatched_count integer;
  v_revision text;
  v_late_count bigint;
BEGIN
  v_preview := public.satellite_source_funding_preview_v1(
    p_source_tournament_id,p_target_tournament_id,p_awards);
  SELECT * INTO v_source FROM public.tournaments WHERE id=p_source_tournament_id;
  SELECT * INTO v_target FROM public.tournaments WHERE id=p_target_tournament_id;

  -- Attribute by any real source link. A movement whose tournament points at
  -- this source but whose registration points elsewhere invalidates both sides
  -- rather than being silently included in either pool.
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'movementId',m.id,'reason','funding_movement_unmatched') ORDER BY m.id),'[]'::jsonb),
    count(*)::integer,
    count(*) FILTER (WHERE m.satellite_funding_phase='late')::integer
    INTO v_unmatched,v_unmatched_count,v_late_unmatched_count
  FROM public.cashier_buyin_movements m
  LEFT JOIN public.tournament_registrations r ON r.id=m.registration_id
  LEFT JOIN public.cashier_refund_requests f ON f.id=m.refund_id
  WHERE m.purpose IN ('buyin','refund')
    AND (m.tournament_id=p_source_tournament_id
      OR r.tournament_id=p_source_tournament_id
      OR f.tournament_id=p_source_tournament_id)
    AND (m.registration_id IS NULL OR r.id IS NULL
      OR m.tournament_id IS DISTINCT FROM r.tournament_id
      OR m.club_id IS DISTINCT FROM r.club_id
      OR (m.purpose='refund' AND (f.id IS NULL
        OR f.registration_id IS DISTINCT FROM r.id
        OR f.tournament_id IS DISTINCT FROM r.tournament_id)));
  IF v_unmatched_count>0 THEN
    v_preview := v_preview || pg_catalog.jsonb_build_object(
      'state','NOT_READY','reason','SOURCE_MOVEMENT_UNMATCHED',
      'sourcePoolVnd',NULL,'feeVnd',NULL,
      'issues',coalesce(v_preview->'issues','[]'::jsonb) || v_unmatched);
  END IF;

  SELECT coalesce(pg_catalog.jsonb_agg(
    CASE WHEN c.row->>'state'='NOT_READY' AND c.row->>'reason'='payment_unconfirmed'
      AND r.cashier_paid_at IS NULL AND r.confirmed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM public.tournament_entries e WHERE e.registration_id=r.id)
    THEN pg_catalog.jsonb_build_object('id',r.id,'state','UNPAID_ATTEMPT')
    ELSE pg_catalog.jsonb_build_object(
      'id',r.id,'player',r.player_id,'club',r.club_id,'tour',r.tournament_id,
      'status',r.status,'buyIn',r.buy_in,'totalPay',r.total_pay,
      'snapshot',r.price_snapshot,'cashierPaidAt',r.cashier_paid_at,
      'confirmedAt',r.confirmed_at,'cancelledAt',r.cancelled_at,
      'cancellationReason',r.cancellation_reason,
      'state',c.row->>'state','reason',c.row->>'reason',
      'pool',c.row->>'buy_in_vnd','fee',c.row->>'fee_vnd') END
    ORDER BY r.id),'[]'::jsonb) INTO v_regs
  FROM public.tournament_registrations r
  CROSS JOIN LATERAL (SELECT private.satellite_registration_pool_row_v1(r.id) AS row) c
  WHERE r.tournament_id=p_source_tournament_id;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',m.id,'registration',m.registration_id,'refund',m.refund_id,
    'purpose',m.purpose,'direction',m.direction,'amount',m.amount,
    'applied',m.applied_amount,'phase',m.satellite_funding_phase)
    ORDER BY m.id),'[]'::jsonb) INTO v_movements
  FROM public.cashier_buyin_movements m
  WHERE m.tournament_id=p_source_tournament_id
    AND m.purpose IN ('buyin','refund')
    AND m.satellite_funding_phase IS DISTINCT FROM 'late';
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',f.id,'registration',f.registration_id,'amount',f.amount,
    'status',f.status,'paidAt',f.paid_at) ORDER BY f.id),'[]'::jsonb)
    INTO v_refunds FROM public.cashier_refund_requests f
    WHERE f.tournament_id=p_source_tournament_id;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',e.id,'registration',e.registration_id,'player',e.player_id,
    'tour',e.tournament_id,'cancelled',e.status='cancelled') ORDER BY e.id),'[]'::jsonb)
    INTO v_entries FROM public.tournament_entries e
    WHERE e.registration_id IN (SELECT r.id FROM public.tournament_registrations r
                                WHERE r.tournament_id=p_source_tournament_id);
  SELECT count(*) INTO v_late_count FROM public.cashier_buyin_movements m
    WHERE m.tournament_id=p_source_tournament_id
      AND m.satellite_funding_phase='late' AND m.purpose IN ('buyin','refund');
  v_revision := 'v2:' || pg_catalog.md5(pg_catalog.jsonb_build_object(
    'source',pg_catalog.jsonb_build_object('id',v_source.id,'club',v_source.club_id,
      'mode',v_source.operations_mode,'closedAt',v_source.registration_closed_at,
      'fencedAt',v_source.satellite_cutoff_fenced_at,'status',v_source.status),
    'target',pg_catalog.jsonb_build_object('id',v_target.id,'club',v_target.club_id,
      'buyIn',v_target.buy_in,'rake',v_target.rake_amount,
      'serviceFee',v_target.service_fee_amount,'status',v_target.status,
      'registrationClosedAt',v_target.registration_closed_at),
    'awards',v_preview->'awardPlan'->'awardLines','registrations',v_regs,
    'movements',v_movements,'refunds',v_refunds,'entries',v_entries,
    'unmatched',v_unmatched,
    'state',v_preview->>'state','pool',v_preview->>'sourcePoolVnd',
    'fee',v_preview->>'feeVnd','shortfall',v_preview->>'obligationShortfallVnd'
  )::text);
  v_preview := v_preview || pg_catalog.jsonb_build_object(
    'previewRevision',v_revision,'lateReceiptCount',v_late_count,
    'unmatchedMovementCount',v_unmatched_count,
    'lateUnmatchedMovementCount',v_late_unmatched_count);
  IF v_source.registration_closed_at IS NOT NULL
     AND v_source.satellite_cutoff_fenced_at IS NULL THEN
    RETURN v_preview || pg_catalog.jsonb_build_object(
      'state','NOT_READY','reason','SOURCE_CUTOFF_UNFENCED',
      'sourcePoolVnd',NULL,'feeVnd',NULL);
  END IF;
  RETURN v_preview;
END $function$;
CREATE FUNCTION private.satellite_funding_preview_legacy_hcm_v1(p_source_tournament_id uuid,p_target_tournament_id uuid,p_awards jsonb)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path='' SET timezone='Asia/Ho_Chi_Minh' AS $$
 SELECT private.satellite_source_funding_preview_legacy_v2(p_source_tournament_id,p_target_tournament_id,p_awards)
$$;
CREATE OR REPLACE FUNCTION public.satellite_source_funding_preview_v2(p_source_tournament_id uuid, p_target_tournament_id uuid, p_awards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_preview jsonb;
  v_source public.tournaments%ROWTYPE;
  v_target public.tournaments%ROWTYPE;
  v_regs jsonb;
  v_movements jsonb;
  v_refunds jsonb;
  v_entries jsonb;
  v_unmatched jsonb;
  v_unmatched_count integer;
  v_late_unmatched_count integer;
  v_revision text;
  v_late_count bigint;
BEGIN
  v_preview := public.satellite_source_funding_preview_v1(
    p_source_tournament_id,p_target_tournament_id,p_awards);
  SELECT * INTO v_source FROM public.tournaments WHERE id=p_source_tournament_id;
  SELECT * INTO v_target FROM public.tournaments WHERE id=p_target_tournament_id;

  -- Attribute by any real source link. A movement whose tournament points at
  -- this source but whose registration points elsewhere invalidates both sides
  -- rather than being silently included in either pool.
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'movementId',m.id,'reason','funding_movement_unmatched') ORDER BY m.id),'[]'::jsonb),
    count(*)::integer,
    count(*) FILTER (WHERE m.satellite_funding_phase='late')::integer
    INTO v_unmatched,v_unmatched_count,v_late_unmatched_count
  FROM public.cashier_buyin_movements m
  LEFT JOIN public.tournament_registrations r ON r.id=m.registration_id
  LEFT JOIN public.cashier_refund_requests f ON f.id=m.refund_id
  WHERE m.purpose IN ('buyin','refund')
    AND (m.tournament_id=p_source_tournament_id
      OR r.tournament_id=p_source_tournament_id
      OR f.tournament_id=p_source_tournament_id)
    AND (m.registration_id IS NULL OR r.id IS NULL
      OR m.tournament_id IS DISTINCT FROM r.tournament_id
      OR m.club_id IS DISTINCT FROM r.club_id
      OR (m.purpose='refund' AND (f.id IS NULL
        OR f.registration_id IS DISTINCT FROM r.id
        OR f.tournament_id IS DISTINCT FROM r.tournament_id)));
  IF v_unmatched_count>0 THEN
    v_preview := v_preview || pg_catalog.jsonb_build_object(
      'state','NOT_READY','reason','SOURCE_MOVEMENT_UNMATCHED',
      'sourcePoolVnd',NULL,'feeVnd',NULL,
      'issues',coalesce(v_preview->'issues','[]'::jsonb) || v_unmatched);
  END IF;

  SELECT coalesce(pg_catalog.jsonb_agg(
    CASE WHEN c.row->>'state'='NOT_READY' AND c.row->>'reason'='payment_unconfirmed'
      AND r.cashier_paid_at IS NULL AND r.confirmed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)
      AND NOT EXISTS (SELECT 1 FROM public.tournament_entries e WHERE e.registration_id=r.id)
    THEN pg_catalog.jsonb_build_object('id',r.id,'state','UNPAID_ATTEMPT')
    ELSE pg_catalog.jsonb_build_object(
      'id',r.id,'player',r.player_id,'club',r.club_id,'tour',r.tournament_id,
      'status',r.status,'buyIn',r.buy_in,'totalPay',r.total_pay,
      'snapshot',r.price_snapshot,'cashierPaidAt',private.satellite_funding_timestamp_v1(r.cashier_paid_at),
      'confirmedAt',private.satellite_funding_timestamp_v1(r.confirmed_at),'cancelledAt',private.satellite_funding_timestamp_v1(r.cancelled_at),
      'cancellationReason',r.cancellation_reason,
      'state',c.row->>'state','reason',c.row->>'reason',
      'pool',c.row->>'buy_in_vnd','fee',c.row->>'fee_vnd') END
    ORDER BY r.id),'[]'::jsonb) INTO v_regs
  FROM public.tournament_registrations r
  CROSS JOIN LATERAL (SELECT private.satellite_registration_pool_row_v1(r.id) AS row) c
  WHERE r.tournament_id=p_source_tournament_id;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',m.id,'registration',m.registration_id,'refund',m.refund_id,
    'purpose',m.purpose,'direction',m.direction,'amount',m.amount,
    'applied',m.applied_amount,'phase',m.satellite_funding_phase)
    ORDER BY m.id),'[]'::jsonb) INTO v_movements
  FROM public.cashier_buyin_movements m
  WHERE m.tournament_id=p_source_tournament_id
    AND m.purpose IN ('buyin','refund')
    AND m.satellite_funding_phase IS DISTINCT FROM 'late';
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',f.id,'registration',f.registration_id,'amount',f.amount,
    'status',f.status,'paidAt',private.satellite_funding_timestamp_v1(f.paid_at)) ORDER BY f.id),'[]'::jsonb)
    INTO v_refunds FROM public.cashier_refund_requests f
    WHERE f.tournament_id=p_source_tournament_id;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',e.id,'registration',e.registration_id,'player',e.player_id,
    'tour',e.tournament_id,'cancelled',e.status='cancelled') ORDER BY e.id),'[]'::jsonb)
    INTO v_entries FROM public.tournament_entries e
    WHERE e.registration_id IN (SELECT r.id FROM public.tournament_registrations r
                                WHERE r.tournament_id=p_source_tournament_id);
  SELECT count(*) INTO v_late_count FROM public.cashier_buyin_movements m
    WHERE m.tournament_id=p_source_tournament_id
      AND m.satellite_funding_phase='late' AND m.purpose IN ('buyin','refund');
  v_revision := 'v2:' || pg_catalog.md5(pg_catalog.jsonb_build_object(
    'source',pg_catalog.jsonb_build_object('id',v_source.id,'club',v_source.club_id,
      'mode',v_source.operations_mode,'closedAt',private.satellite_funding_timestamp_v1(v_source.registration_closed_at),
      'fencedAt',private.satellite_funding_timestamp_v1(v_source.satellite_cutoff_fenced_at),'status',v_source.status),
    'target',pg_catalog.jsonb_build_object('id',v_target.id,'club',v_target.club_id,
      'buyIn',v_target.buy_in,'rake',v_target.rake_amount,
      'serviceFee',v_target.service_fee_amount,'status',v_target.status,
      'registrationClosedAt',private.satellite_funding_timestamp_v1(v_target.registration_closed_at)),
    'awards',v_preview->'awardPlan'->'awardLines','registrations',v_regs,
    'movements',v_movements,'refunds',v_refunds,'entries',v_entries,
    'unmatched',v_unmatched,
    'state',v_preview->>'state','pool',v_preview->>'sourcePoolVnd',
    'fee',v_preview->>'feeVnd','shortfall',v_preview->>'obligationShortfallVnd'
  )::text);
  v_preview := v_preview || pg_catalog.jsonb_build_object(
    'previewRevision',v_revision,'lateReceiptCount',v_late_count,
    'unmatchedMovementCount',v_unmatched_count,
    'lateUnmatchedMovementCount',v_late_unmatched_count);
  IF v_source.registration_closed_at IS NOT NULL
     AND v_source.satellite_cutoff_fenced_at IS NULL THEN
    RETURN v_preview || pg_catalog.jsonb_build_object(
      'state','NOT_READY','reason','SOURCE_CUTOFF_UNFENCED',
      'sourcePoolVnd',NULL,'feeVnd',NULL);
  END IF;
  RETURN v_preview;
END $function$;
CREATE OR REPLACE FUNCTION public.op_tournament_activate_v1(p_tournament_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_legacy_preview jsonb;v_actor uuid:=auth.uid();v_runtime online_tournament_private.runtimes_v1%ROWTYPE;
  v_plan public.satellite_award_plans%ROWTYPE;v_source public.tournaments%ROWTYPE;
  v_prior online_tournament_private.activation_requests_v1%ROWTYPE;
  v_target uuid;v_id uuid;v_preview jsonb;v_clock jsonb;v_started jsonb;v_proof jsonb;v_snapshot jsonb;v_entries integer;
BEGIN
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'tournament_runtime_activation_intent_invalid' USING ERRCODE='22023';END IF;
  SELECT target_tournament_id INTO v_target FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id;
  -- Same parent order as the canonical funding lock and ticket issue paths.
  FOR v_id IN SELECT id FROM public.tournaments WHERE id IN(p_tournament_id,v_target)ORDER BY id LOOP
    PERFORM 1 FROM public.tournaments WHERE id=v_id FOR UPDATE;
  END LOOP;
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_activate:'||v_actor::text||':'||p_request_id::text,0));
  SELECT * INTO v_prior FROM online_tournament_private.activation_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.tournament_id<>p_tournament_id THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true,'currentPhase',v_runtime.phase,'currentRuntimeEpoch',v_runtime.runtime_epoch);
  END IF;
  IF v_runtime.phase<>'prepared' OR EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_already_activated' USING ERRCODE='23505';END IF;
  PERFORM online_tournament_private.assert_physical_table_v1(b.online_table_id)FROM online_tournament_private.table_bindings_v1 b WHERE b.tournament_id=p_tournament_id;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(v_runtime.club_id);
  SELECT * INTO v_plan FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id FOR SHARE;
  SELECT * INTO v_source FROM public.tournaments WHERE id=p_tournament_id;
  IF v_plan.source_tournament_id IS NULL OR v_plan.club_id IS DISTINCT FROM v_runtime.club_id
    OR v_plan.lock_request_id IS NULL OR v_plan.source_preview_revision IS NULL
    OR v_plan.source_snapshot->>'state'IS DISTINCT FROM 'READY'
    OR v_source.operations_mode IS DISTINCT FROM 'satellite' OR v_source.registration_closed_at IS NULL OR v_source.satellite_cutoff_fenced_at IS NULL
    OR v_source.status IN('cancelled','completed')OR v_source.live_status='finished'
    OR NOT EXISTS(SELECT 1 FROM public.tournaments WHERE id=v_target AND club_id=v_runtime.club_id)
    OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_funded_plan_required' USING ERRCODE='23514';END IF;
  v_preview:=public.satellite_source_funding_preview_v2(p_tournament_id,v_target,v_plan.award_lines);
  IF v_preview->>'state'IS DISTINCT FROM 'READY'THEN
    RAISE EXCEPTION 'tournament_runtime_funding_source_changed' USING ERRCODE='23514';END IF;
  IF v_preview->>'previewRevision'IS DISTINCT FROM v_plan.source_preview_revision THEN
    -- Preserve an immutable legacy lock only through the exact original digest
    -- over current source rows, with identical current financial semantics.
    v_legacy_preview:=private.satellite_source_funding_preview_legacy_v2(p_tournament_id,v_target,v_plan.award_lines);
    IF v_legacy_preview->>'state'IS DISTINCT FROM 'READY'
      OR v_legacy_preview->>'previewRevision'IS DISTINCT FROM v_plan.source_preview_revision
      OR(v_legacy_preview-'previewRevision')IS DISTINCT FROM(v_preview-'previewRevision')THEN
      -- Explicitly observed pre406 REST context; function-local setting restores
      -- the caller automatically. No historical lock, price or fee is rewritten.
      v_legacy_preview:=private.satellite_funding_preview_legacy_hcm_v1(p_tournament_id,v_target,v_plan.award_lines);
    END IF;
    IF v_legacy_preview->>'state'IS DISTINCT FROM 'READY'
      OR v_legacy_preview->>'previewRevision'IS DISTINCT FROM v_plan.source_preview_revision
      OR(v_legacy_preview-'previewRevision')IS DISTINCT FROM(v_preview-'previewRevision')THEN
      RAISE EXCEPTION 'tournament_runtime_funding_source_changed' USING ERRCODE='23514';END IF;
    -- Lifecycle evidence keeps the original locked revision, including replay.
    v_preview:=v_legacy_preview;
  END IF;
  IF v_runtime.rules->>'engineVersion'<>'ge-1.7'THEN RAISE EXCEPTION 'tournament_runtime_engine_unsupported' USING ERRCODE='23514';END IF;
  PERFORM 1 FROM public.tournament_levels WHERE tournament_id=p_tournament_id ORDER BY level_number FOR SHARE;
  IF (SELECT count(*)FROM public.tournament_levels WHERE tournament_id=p_tournament_id)<>jsonb_array_length(v_runtime.rules->'levels')
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_runtime.rules->'levels')l
      LEFT JOIN public.tournament_levels c ON c.tournament_id=p_tournament_id AND c.level_number=(l->>'level')::int
      WHERE c.id IS NULL OR c.small_blind::text IS DISTINCT FROM l->>'smallBlind'OR c.big_blind::text IS DISTINCT FROM l->>'bigBlind'
        OR c.ante::text IS DISTINCT FROM l->>'ante'OR c.duration_minutes::bigint*60 IS DISTINCT FROM(l->>'durationSeconds')::bigint
        OR c.is_break IS DISTINCT FROM(l->>'isBreak')::boolean)THEN
    RAISE EXCEPTION 'tournament_runtime_level_source_changed' USING ERRCODE='23514';END IF;
  PERFORM 1 FROM online_tournament_private.entries_v1 s JOIN public.tournament_entries e ON e.id=s.entry_id
    JOIN public.tournament_registrations r ON r.id=s.registration_id WHERE s.tournament_id=p_tournament_id ORDER BY e.id FOR SHARE OF e,r;
  SELECT count(*)INTO v_entries FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id;
  IF v_entries<2 OR (SELECT count(*)FROM online_tournament_private.entries_v1 s
      JOIN public.tournament_entries e ON e.id=s.entry_id AND e.registration_id=s.registration_id AND e.player_id=s.player_id AND e.tournament_id=s.tournament_id
      JOIN public.tournament_registrations r ON r.id=s.registration_id AND r.player_id=s.player_id AND r.tournament_id=s.tournament_id AND r.club_id=v_runtime.club_id
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=s.entry_id
      JOIN online_tournament_private.table_bindings_v1 t ON t.online_table_id=b.online_table_id AND t.tournament_id=s.tournament_id
      JOIN public.online_poker_tables ot ON ot.id=t.online_table_id AND ot.club_id=v_runtime.club_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no AND ps.user_id=s.player_id AND ps.stack=s.initial_stack AND ps.status='sitting'
      WHERE s.tournament_id=p_tournament_id AND e.status IN('registered','seated')AND e.current_stack=s.initial_stack
        AND r.status='confirmed'AND(r.total_pay=0 OR r.cashier_paid_at IS NOT NULL))<>v_entries
    OR EXISTS(SELECT 1 FROM public.tournament_hands WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id WHERE b.tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_entry_source_changed' USING ERRCODE='23514';END IF;
  IF v_source.clock_started_at IS NULL THEN
    v_started:=public.floor_start_tournament_clock(p_tournament_id);
    IF(v_started->>'ok')IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'tournament_runtime_clock_not_ready' USING ERRCODE='23514';END IF;
  END IF;
  v_clock:=public.get_tournament_clock(p_tournament_id);
  IF v_clock->'current_level'IS NULL OR v_clock->'current_level'='null'::jsonb THEN
    RAISE EXCEPTION 'tournament_runtime_clock_not_ready' USING ERRCODE='23514';END IF;
  v_snapshot:=to_jsonb(v_plan);
  INSERT INTO online_tournament_private.lifecycles_v1(tournament_id,funding_snapshot,funding_digest,activated_by)
    VALUES(p_tournament_id,v_snapshot,md5(v_snapshot::text),v_actor);
  UPDATE online_tournament_private.runtimes_v1 SET phase=CASE WHEN v_clock->>'clock_paused_at'IS NULL THEN 'running'ELSE 'paused'END,
    runtime_epoch=runtime_epoch+1 WHERE tournament_id=p_tournament_id RETURNING * INTO v_runtime;
  v_proof:=jsonb_build_object('version',1,'status','activated','tournamentId',p_tournament_id,'actorId',v_actor,'requestId',p_request_id,
    'runtimeEpoch',v_runtime.runtime_epoch,'phase',v_runtime.phase,'fundingDigest',md5(v_snapshot::text),'fundingRevision',v_plan.source_preview_revision,
    'ticketTotal',v_plan.ticket_total,'clockStartedAt',(SELECT clock_started_at FROM public.tournaments WHERE id=p_tournament_id),
    'replayed',false,'currentPhase',v_runtime.phase,'currentRuntimeEpoch',v_runtime.runtime_epoch);
  INSERT INTO online_tournament_private.activation_requests_v1(actor_id,request_id,tournament_id,receipt)VALUES(v_actor,p_request_id,p_tournament_id,v_proof);
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  RETURN v_proof;
END $function$;
REVOKE ALL ON FUNCTION private.satellite_funding_timestamp_v1(timestamp with time zone),
 private.satellite_source_funding_preview_legacy_v2(uuid,uuid,jsonb),
 private.satellite_funding_preview_legacy_hcm_v1(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
