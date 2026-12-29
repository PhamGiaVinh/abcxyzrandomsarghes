-- Read-only assertions for the isolated joined2027 TEST database.
-- In the same transaction set test.digest_registration to a pending registration UUID
-- and test.digest_phase to unpaid, partial, paid or retry. Use the manual-bank RPC
-- to collect 4000, then 6100, then replay the same final request. The TEST club
-- has no other paid registrations that day. Keep two unpaid peers on the tour.
DO $test$
DECLARE
  phase text := current_setting('test.digest_phase');
  reg uuid := current_setting('test.digest_registration')::uuid;
  r public.tournament_registrations%ROWTYPE;
  business_day date;
  facts jsonb;
  posted bigint;
  movements integer;
  full_payment boolean := phase IN ('paid','retry');
BEGIN
  IF current_database()<>'joined2027' OR current_setting('transaction_read_only')<>'on'
     OR phase NOT IN ('unpaid','partial','paid','retry') THEN
    RAISE EXCEPTION 'isolated_read_only_fixture_required';
  END IF;
  SELECT * INTO STRICT r FROM public.tournament_registrations WHERE id=reg;
  SELECT (start_time AT TIME ZONE 'Asia/Ho_Chi_Minh' - interval '6 hours')::date
    INTO STRICT business_day FROM public.tournaments
    WHERE id=r.tournament_id AND club_id=r.club_id AND name='V11 TEST local';
  IF r.status IS DISTINCT FROM 'pending' OR r.total_pay IS DISTINCT FROM 10100
     OR (r.cashier_paid_at IS NOT NULL) IS DISTINCT FROM full_payment THEN
    RAISE EXCEPTION 'unexpected_registration_state';
  END IF;
  SELECT count(*),coalesce(sum(applied_amount),0) INTO movements,posted
    FROM public.cashier_buyin_movements
    WHERE registration_id=reg AND tournament_id=r.tournament_id AND club_id=r.club_id
      AND method='bank' AND purpose='buyin' AND direction='in';
  IF (movements,posted) IS DISTINCT FROM
     (CASE phase WHEN 'unpaid' THEN 0 WHEN 'partial' THEN 1 ELSE 2 END,
      CASE phase WHEN 'unpaid' THEN 0 WHEN 'partial' THEN 4000 ELSE 10100 END) THEN
    RAISE EXCEPTION 'movement_mismatch';
  END IF;
  facts:=private.owner_digest_source_facts_at_v3(r.club_id,business_day,'Asia/Ho_Chi_Minh',clock_timestamp());
  IF (facts#>>'{metrics,registrations,value}')::numeric IS DISTINCT FROM
       (CASE WHEN full_payment THEN 1 ELSE 0 END)
     OR (facts#>>'{metrics,rake_retained_vnd,value}')::numeric IS DISTINCT FROM
       (CASE WHEN full_payment THEN 100 ELSE 0 END)
     OR (facts#>>'{metrics,attendance,value}')::numeric IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'paid_waiting_digest_mismatch';
  END IF;
END $test$;
