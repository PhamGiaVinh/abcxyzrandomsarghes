-- Actual paid/re-entry/Floor383 fixture; no production or synthetic chip reset.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $test$
DECLARE f jsonb:=current_setting('vinpoker.test.refund385_fixture')::jsonb;
 played jsonb;no_show jsonb;moved jsonb;reply jsonb;before_report jsonb;after_report jsonb;v_refund_id uuid;
 history_before text;history_after text;income_before text;income_after text;movement_before bigint;movement_after bigint;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_e08_refund385_%' THEN RAISE EXCEPTION 'refund385_isolated_test_only';END IF;
 played:=f->'sources'->0;
 SELECT value INTO no_show FROM jsonb_array_elements(f->'sources') WHERE value->>'noArrival'='true';
 SELECT value INTO moved FROM jsonb_array_elements(f->'sources') WHERE value->>'movedForRefund'='true';
 IF played->>'entry' IS NULL OR no_show->>'entry' IS NULL THEN RAISE EXCEPTION 'actual_paid_busted_fixture_required';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tournament_entries e JOIN public.tournament_seats s ON s.entry_id=e.id
   WHERE e.id=(played->>'entry')::uuid AND e.status='busted' AND e.current_stack=0 AND e.busted_at IS NOT NULL
   AND NOT s.is_active AND s.status='busted' AND s.chip_count>0)
 THEN RAISE EXCEPTION 'retained_historical_busted_chips_required';END IF;
 IF NOT EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 WHERE entry_id=(played->>'entry')::uuid)
  OR EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 WHERE entry_id=(no_show->>'entry')::uuid)
 THEN RAISE EXCEPTION 'played_vs_no_show_explicit_proof_required';END IF;
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) FROM public.tournament_chip_counts t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM private.player_crm_merges_v1 t)
 )::text) INTO history_before;
 SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]')::text) INTO income_before
  FROM public.cashier_buyin_movements m WHERE club_id=(f->>'club')::uuid AND direction='in';
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 before_report:=public.get_owner_player_crm_v1((f->>'club')::uuid);
 IF before_report->>'ok' IS DISTINCT FROM 'true' OR before_report->'totals'->>'played_entries' IS DISTINCT FROM '4' OR before_report->'totals'->>'played_people' IS DISTINCT FROM '1'
  OR before_report->'totals'->>'played_flights' IS DISTINCT FROM '2' OR before_report->'totals'->>'played_parents' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'crm_fixture_1_1_2_4_required';END IF;
 v_refund_id:=(played->'refundRequest'->>'refund_id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'cashier',true);
 reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
 IF reply->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'cashier_bypassed_floor_role';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'floor',true);
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-FLOOR-NO-CASHIER','TEST Floor cannot execute Cashier payout');
 IF reply->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'floor_bypassed_cashier_role';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'foreignOwner',true);
 reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
 IF reply->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'foreign_club_owner_cleared_refund';END IF;
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-FOREIGN-OWNER','TEST another club owner cannot refund');
 IF reply->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'foreign_club_owner_paid_refund';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 -- Negative fixture variants roll back independently; no historical correction
 -- is used to make a real refund succeed.
 BEGIN
  UPDATE public.tournament_seats SET is_active=true,status='active',chip_count=0
   WHERE id=(SELECT seat_id FROM public.tournament_entries WHERE id=(played->>'entry')::uuid);
  reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
  IF reply->>'error' IS DISTINCT FROM 'floor_must_clear_chips_and_entry' THEN RAISE EXCEPTION 'active_zero_chip_seat_cleared: %',reply;END IF;
  RAISE EXCEPTION USING ERRCODE='ZT385',MESSAGE='rollback negative fixture';
 EXCEPTION WHEN SQLSTATE 'ZT385' THEN NULL;END;
 BEGIN
  UPDATE public.tournament_entries SET current_stack=1 WHERE id=(played->>'entry')::uuid;
  reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
  IF reply->>'error' IS DISTINCT FROM 'floor_must_clear_chips_and_entry' THEN RAISE EXCEPTION 'inconsistent_busted_stack_cleared: %',reply;END IF;
  RAISE EXCEPTION USING ERRCODE='ZT385',MESSAGE='rollback negative fixture';
 EXCEPTION WHEN SQLSTATE 'ZT385' THEN NULL;END;
 BEGIN
  UPDATE public.tournament_seats SET status='moved'
   WHERE id=(SELECT seat_id FROM public.tournament_entries WHERE id=(played->>'entry')::uuid);
  reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
  IF reply->>'error' IS DISTINCT FROM 'floor_must_clear_chips_and_entry' THEN RAISE EXCEPTION 'missing_terminal_bust_marker_cleared: %',reply;END IF;
  RAISE EXCEPTION USING ERRCODE='ZT385',MESSAGE='rollback negative fixture';
 EXCEPTION WHEN SQLSTATE 'ZT385' THEN NULL;END;
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-NO-FLOOR','TEST must require explicit Floor clearance');
 IF reply->>'error' IS DISTINCT FROM 'floor_clearance_required' THEN RAISE EXCEPTION 'busted_refund_bypassed_floor: %',reply;END IF;
 reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'played_refund_cannot_clear_retained_historical_busted_seat: %',reply;END IF;
 BEGIN
  UPDATE public.tournament_seats SET is_active=true,status='active'
   WHERE id=(SELECT seat_id FROM public.tournament_entries WHERE id=(played->>'entry')::uuid);
  reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-STALE-FLOOR','TEST stale Floor clearance cannot pay');
  IF reply->>'error' IS DISTINCT FROM 'active_seat_or_chips' THEN RAISE EXCEPTION 'stale_floor_clearance_paid: %',reply;END IF;
  RAISE EXCEPTION USING ERRCODE='ZT385',MESSAGE='rollback negative fixture';
 EXCEPTION WHEN SQLSTATE 'ZT385' THEN NULL;END;
 SELECT count(*) INTO movement_before FROM public.cashier_buyin_movements m WHERE m.refund_id=v_refund_id AND direction='out';
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-PLAYED-REFUND','TEST explicit received-seat history retained');
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'played_refund_not_completed: %',reply;END IF;
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-PLAYED-REFUND','TEST explicit received-seat history retained');
 IF reply->>'already_paid' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'played_refund_retry_failed: %',reply;END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'floor',true);
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-PLAYED-REFUND','TEST paid result still checks current Cashier role');
 IF reply->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'paid_refund_result_leaked_to_floor';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 SELECT count(*) INTO movement_after FROM public.cashier_buyin_movements m WHERE m.refund_id=v_refund_id AND direction='out';
 IF movement_after<>movement_before+1 THEN RAISE EXCEPTION 'duplicate_refund_movement';END IF;
 reply:=public.cashier_request_refund_v1((no_show->>'registration')::uuid,'TEST paid no-show with no received-seat confirmation');
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'no_show_refund_request_failed: %',reply;END IF;
 v_refund_id:=(reply->>'refund_id')::uuid;
 reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'no_show_refund_floor_clear_failed: %',reply;END IF;
 reply:=public.cashier_complete_refund_v1(v_refund_id,40000,60000,'CRM385-NOSHOW-REFUND','TEST split cash/bank no-show refund, no attendance created');
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'no_show_refund_complete_failed: %',reply;END IF;
 reply:=public.cashier_complete_refund_v1(v_refund_id,40000,60000,'CRM385-NOSHOW-REFUND','TEST split cash/bank no-show refund, no attendance created');
 IF reply->>'already_paid' IS DISTINCT FROM 'true' OR
  (SELECT count(*) FROM public.cashier_buyin_movements m WHERE m.refund_id=v_refund_id AND direction='out')<>2 OR
  (SELECT sum(applied_amount) FROM public.cashier_buyin_movements m WHERE m.refund_id=v_refund_id AND direction='out') IS DISTINCT FROM 100000::numeric
 THEN RAISE EXCEPTION 'split_refund_retry_or_conservation_failed';END IF;
 IF moved->>'entry' IS NULL OR NOT EXISTS(SELECT 1 FROM public.tournament_seats
  WHERE entry_id=(moved->>'entry')::uuid AND status='moved' AND NOT is_active AND chip_count>0)
 THEN RAISE EXCEPTION 'actual_canonical_move_then_bust_required';END IF;
 reply:=public.cashier_request_refund_v1((moved->>'registration')::uuid,'TEST actual received-seat move then terminal bust refund');
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'moved_refund_request_failed: %',reply;END IF;
 v_refund_id:=(reply->>'refund_id')::uuid;
 reply:=public.cashier_floor_clear_refund_v1(v_refund_id);
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'moved_historical_seat_clear_failed: %',reply;END IF;
 reply:=public.cashier_complete_refund_v1(v_refund_id,0,100000,'CRM385-MOVED-REFUND','TEST preserve both moved and terminal seat history');
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'moved_refund_complete_failed: %',reply;END IF;
 after_report:=public.get_owner_player_crm_v1((f->>'club')::uuid);
 IF after_report->'totals' IS DISTINCT FROM before_report->'totals' THEN RAISE EXCEPTION 'refund_changed_attendance_counts: %',after_report;END IF;
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) FROM public.tournament_chip_counts t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM private.player_crm_merges_v1 t)
 )::text) INTO history_after;
 IF history_after IS DISTINCT FROM history_before THEN RAISE EXCEPTION 'refund_rewrote_busted_seat_entry_chip_or_attendance_history';END IF;
 SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]')::text) INTO income_after
  FROM public.cashier_buyin_movements m WHERE club_id=(f->>'club')::uuid AND direction='in';
 IF income_after IS DISTINCT FROM income_before OR
  (SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE club_id=(f->>'club')::uuid AND direction='out' AND purpose='refund') IS DISTINCT FROM 300000::numeric
 THEN RAISE EXCEPTION 'refund_income_or_outflow_conservation_failed';END IF;
 RAISE NOTICE 'PASS played/no-show/moved refund; active/inconsistent/stale-clearance denied; one payment on retry; 300000 exact outflow; 1/1/2/4 and historical chips/entries/arrivals/aliases conserved';
END $test$;
ROLLBACK;
