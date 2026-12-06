-- Native source-query tests on the real owned catalog; NOT operational-writer/Auth/UAT proof.
-- psql variables club_id/player_a/player_b must identify designated owned fixtures.
-- Every inserted source fixture rolls back. Never run against production.
\set ON_ERROR_STOP on
BEGIN;
DO $target$
BEGIN
  IF current_database() !~ '^vinpoker_digest_facts_' OR current_user<>'postgres'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN
    RAISE EXCEPTION 'digest_facts_test_target_rejected';
  END IF;
END $target$;
CREATE TEMP TABLE digest_facts_test_inputs(club_id uuid,player_a uuid,player_b uuid);
INSERT INTO digest_facts_test_inputs VALUES(:'club_id',:'player_a',:'player_b');
DO $tests$
DECLARE c uuid; pa uuid; pb uuid; t uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  e uuid:=gen_random_uuid(); d uuid; s uuid; period uuid; run uuid; next_tour uuid:=gen_random_uuid();
  department public.staff.department%TYPE; f jsonb; m record; tested integer:=0;
  a timestamptz:='2026-09-01 06:00 Asia/Ho_Chi_Minh';
  b timestamptz:='2026-09-02 06:00 Asia/Ho_Chi_Minh';
BEGIN
  SELECT club_id,player_a,player_b INTO c,pa,pb FROM digest_facts_test_inputs;
  IF c IS NULL OR pa IS NULL OR pb IS NULL OR pa=pb THEN RAISE EXCEPTION 'invalid_owned_fixture_inputs'; END IF;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (SELECT count(*) FROM jsonb_object_keys(f->'metrics'))<>9 THEN RAISE EXCEPTION 'expected_nine_metrics'; END IF;
  FOR m IN SELECT * FROM jsonb_each(f->'metrics') LOOP
    IF m.value->>'state'<>'AVAILABLE' OR (m.value->>'value')::numeric<>0 THEN
      RAISE EXCEPTION 'fixture_club_not_empty_for_baseline_metric_%',m.key;
    END IF;
  END LOOP;
  tested:=tested+1;

  INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,service_fee_amount)
    VALUES(t,c,'TEST digest source facts','live','registering',a,100000,10000,2000);
  INSERT INTO public.tournament_registrations(id,tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,confirmed_at,price_snapshot)
    VALUES(r,t,pa,c,100000,112000,'TEST-'||r::text,'confirmed',a+interval '1 hour',
      jsonb_build_object('buy_in',100000,'rake',10000,'service_fee',2000,'platform_fee',0,'total_pay',112000));
  INSERT INTO public.tournament_entries(id,tournament_id,registration_id,player_id,entry_no,source,status)
    VALUES(e,t,r,pa,1,'offline','busted'),(gen_random_uuid(),t,r,pa,2,'offline','registered');
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,registrations,value}')::numeric<>1 OR (f#>>'{metrics,entries,value}')::numeric<>2
    OR (f#>>'{metrics,attendance,value}')::numeric<>1 THEN RAISE EXCEPTION 'cohort_or_distinct_player_entry_count'; END IF;
  tested:=tested+1;
  UPDATE public.tournaments SET rake_amount=99000,service_fee_amount=88000 WHERE id=t;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,rake_retained_vnd,value}')::numeric<>10000 OR (f#>>'{metrics,service_fee_vnd,value}')::numeric<>2000 THEN
    RAISE EXCEPTION 'historical_fee_recalculated_from_current_config'; END IF;
  tested:=tested+1;

  INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,service_fee_amount)
    VALUES(next_tour,c,'TEST next business window','live','registering',b,100000,99000,88000);
  INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,confirmed_at,price_snapshot)
    VALUES(next_tour,pb,c,100000,102000,'TEST-zero-'||gen_random_uuid(),'confirmed',b,
      jsonb_build_object('buy_in',100000,'rake',0,'service_fee',2000,'platform_fee',0,'total_pay',102000));
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,registrations,value}')::numeric<>1 THEN RAISE EXCEPTION 'cohort_end_boundary_included_next_tour'; END IF;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-02','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,registrations,value}')::numeric<>1 OR (f#>>'{metrics,rake_retained_vnd,value}')::numeric<>0
    OR f#>>'{metrics,rake_retained_vnd,state}'<>'AVAILABLE' OR (f#>>'{metrics,service_fee_vnd,value}')::numeric<>2000 THEN
    RAISE EXCEPTION 'captured_zero_rake_or_service_fee_or_start_boundary'; END IF;
  tested:=tested+2;

  -- New ledger fixtures for damage/legacy handling, rolled back as a subtransaction.
  BEGIN
    INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,confirmed_at)
      VALUES(t,pb,c,100000,100000,'TEST-legacy-'||gen_random_uuid(),'confirmed',a+interval '2 hours');
    f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
    IF f#>>'{metrics,rake_retained_vnd,state}'<>'UNAVAILABLE' OR f#>'{metrics,rake_retained_vnd,value}'<>'null'::jsonb
      OR f#>>'{metrics,service_fee_vnd,state}'<>'UNAVAILABLE' OR (f#>>'{metrics,registrations,value}')::numeric<>2 THEN
      RAISE EXCEPTION 'legacy_split_became_zero_or_partial_fee'; END IF;
    RAISE EXCEPTION 'rollback_legacy_fixture';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'rollback_legacy_fixture' THEN RAISE; END IF; END;
  tested:=tested+1;

  -- Bagged entries require the canonical bagging/release writer. Do not fabricate
  -- its permit or bypass the live guard; that operational-writer case remains open.
  BEGIN
    INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status)
      VALUES(t,pb,1,'offline','registered');
    f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
    IF f#>>'{metrics,entries,state}'<>'UNAVAILABLE' OR f#>'{metrics,entries,value}'<>'null'::jsonb THEN
      RAISE EXCEPTION 'unlinked_entry_was_silently_dropped_from_source'; END IF;
    RAISE EXCEPTION 'rollback_unlinked_fixture';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'rollback_unlinked_fixture' THEN RAISE; END IF; END;
  tested:=tested+1;

  SELECT enumlabel INTO department FROM pg_enum WHERE enumtypid=(SELECT atttypid FROM pg_attribute
    WHERE attrelid='public.staff'::regclass AND attname='department') ORDER BY enumsortorder LIMIT 1;
  INSERT INTO public.staff(club_id,user_id,full_name,department) VALUES(c,pa,'TEST worker',department) RETURNING id INTO s;
  INSERT INTO public.dealers(club_id,user_id,full_name) VALUES(c,pa,'TEST same worker') RETURNING id INTO d;
  INSERT INTO public.staff_attendance(staff_id,shift_date,status,check_in_time,check_out_time)
    VALUES(s,'2026-09-01','checked_out',a-interval '1 hour',a+interval '1 hour');
  INSERT INTO public.dealer_attendance(dealer_id,shift_date,status,check_in_time,check_out_time)
    VALUES(d,'2026-09-01','checked_out',a,a+interval '2 hours');
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,staff,value}')::numeric<>1 THEN RAISE EXCEPTION 'worker_overlap_or_role_deduplication'; END IF;
  tested:=tested+1;

  INSERT INTO public.fnb_orders(club_id,status,source,subtotal_vnd,paid_at,cancelled_at)
    VALUES(c,'cancelled','counter',50000,a+interval '6 hours',b+interval '6 hours');
  INSERT INTO public.fnb_orders(club_id,status,source,subtotal_vnd,paid_at,is_comp)
    VALUES(c,'paid','counter',99000,b+interval '4 hours',true),
      (c,'paid','counter',7000,b+interval '1 day',false);
  f:=private.owner_digest_source_facts_v3(c,'2026-09-01','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,fnb_net_revenue_vnd,value}')::numeric<>50000 THEN RAISE EXCEPTION 'original_sale_event_lost_after_refund'; END IF;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-02','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,fnb_net_revenue_vnd,value}')::numeric<>-50000 THEN RAISE EXCEPTION 'signed_refund_day_or_comp_exclusion'; END IF;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,fnb_net_revenue_vnd,value}')::numeric<>7000 THEN RAISE EXCEPTION 'half_open_business_boundary'; END IF;
  tested:=tested+3;

  UPDATE public.tournament_entries SET status='finished',finished_place=1 WHERE id=e;
  INSERT INTO public.tournament_payout_runs(tournament_id,status,entries_snapshot,buy_in_snapshot,prize_pool_snapshot,
      effective_floor,itm_percent,archetype,min_cash_x,rounding_unit,source,itm_places)
    VALUES(t,'applied',2,100000,200000,0,50,'DAILY',1,1000,'close',1) RETURNING id INTO run;
  INSERT INTO public.tournament_prizes(tournament_id,position,percentage,amount) VALUES(t,1,100,200000);
  BEGIN
    INSERT INTO public.tournament_prize_payments(tournament_id,club_id,finished_place,prize_amount,status,method)
      VALUES(t,c,1,210000,'paid','bank');
    f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
    IF f#>>'{metrics,pending_liabilities_vnd,state}'<>'UNAVAILABLE' OR f#>'{metrics,pending_liabilities_vnd,value}'<>'null'::jsonb THEN
      RAISE EXCEPTION 'overpayment_was_clamped_or_hidden'; END IF;
    RAISE EXCEPTION 'rollback_overpayment_fixture';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'rollback_overpayment_fixture' THEN RAISE; END IF; END;
  INSERT INTO public.tournament_prize_payments(tournament_id,club_id,finished_place,prize_amount,status,method)
    VALUES(t,c,1,60000,'paid','cash');
  f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,pending_liabilities_vnd,value}')::numeric<>140000 THEN RAISE EXCEPTION 'current_liability_grain_or_paid_subtraction'; END IF;
  tested:=tested+2;
  BEGIN
    PERFORM private.owner_digest_source_facts_v3(c,'2026-09-01','invalid/not-a-timezone');
    RAISE EXCEPTION 'unknown_timezone_was_accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'digest_facts_invalid_request' THEN RAISE; END IF; END;
  BEGIN
    PERFORM private.owner_digest_source_facts_v3(gen_random_uuid(),'2026-09-01','Asia/Ho_Chi_Minh');
    RAISE EXCEPTION 'unknown_club_became_empty_day';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'digest_facts_club_not_found' THEN RAISE; END IF; END;
  tested:=tested+2;

  INSERT INTO public.payroll_periods(club_id,period_year,period_month,period_start,period_end,status)
    VALUES(c,2026,9,'2026-09-01','2026-09-30','approved') RETURNING id INTO period;
  INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,status,net_pay_vnd)
    VALUES(d,c,period,'full_time','pending',100000);
  f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,payroll_provisional_vnd,value}')::numeric<>100000 THEN RAISE EXCEPTION 'provisional_payroll_source'; END IF;
  INSERT INTO public.payment_records(period_id,club_id,status,total_net_vnd,dealer_count,prepared_by)
    VALUES(period,c,'prepared',100000,1,pa);
  f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,payroll_provisional_vnd,value}')::numeric<>100000 THEN RAISE EXCEPTION 'prepared_payroll_counted_twice'; END IF;
  UPDATE public.payment_records SET status='paid',paid_at=now(),paid_by=pa WHERE period_id=period;
  f:=private.owner_digest_source_facts_v3(c,'2026-09-03','Asia/Ho_Chi_Minh');
  IF (f#>>'{metrics,payroll_provisional_vnd,value}')::numeric<>0 THEN RAISE EXCEPTION 'paid_payroll_still_pending'; END IF;
  tested:=tested+3;

  f:=private.owner_digest_source_facts_v3(c,'2026-10-31','America/New_York');
  IF (f->>'windowEndUtc')::timestamptz-(f->>'windowStartUtc')::timestamptz<>interval '25 hours' THEN RAISE EXCEPTION 'dst_fall_window'; END IF;
  f:=private.owner_digest_source_facts_v3(c,'2026-03-07','America/New_York');
  IF (f->>'windowEndUtc')::timestamptz-(f->>'windowStartUtc')::timestamptz<>interval '23 hours' THEN RAISE EXCEPTION 'dst_spring_window'; END IF;
  tested:=tested+2;
  IF has_function_privilege('anon','private.owner_digest_source_facts_v3(uuid,date,text)','EXECUTE')
    OR has_function_privilege('authenticated','private.owner_digest_source_facts_v3(uuid,date,text)','EXECUTE')
    OR has_function_privilege('service_role','private.owner_digest_source_facts_v3(uuid,date,text)','EXECUTE') THEN RAISE EXCEPTION 'internal_facts_exposed'; END IF;
  tested:=tested+1;
  RAISE NOTICE 'DIGEST_FACTS_NATIVE_CASES_PASS:%',tested;
END $tests$;
ROLLBACK;

