-- Local joined2027 TEST only. Run in a read-only transaction using
-- test.digest_registration and test.digest_phase on the same fixture as
-- ownerDigestPaidWaiting.native.sql. The only paid guest pays 4000 cash,
-- then 6100 by manual bank. Replay the bank intent and the refund completion.
DO $test$
DECLARE
  phase text := current_setting('test.digest_phase');
  reg uuid := current_setting('test.digest_registration')::uuid;
  r public.tournament_registrations%ROWTYPE;
  business_day date;
  facts jsonb;
  movements text;
  full_payment boolean := phase IN ('paid','retry','requested','refunded');
  counted boolean := full_payment AND phase<>'refunded';
  expected text := 'in:cash:4000';
BEGIN
  IF current_database()<>'joined2027' OR current_setting('transaction_read_only')<>'on'
     OR phase NOT IN ('partial','paid','retry','requested','refunded') THEN
    RAISE EXCEPTION 'isolated_read_only_fixture_required';
  END IF;
  SELECT * INTO STRICT r FROM public.tournament_registrations WHERE id=reg;
  SELECT (start_time AT TIME ZONE 'Asia/Ho_Chi_Minh' - interval '6 hours')::date
    INTO STRICT business_day FROM public.tournaments
    WHERE id=r.tournament_id AND club_id=r.club_id AND name='V11 TEST local';
  IF r.total_pay IS DISTINCT FROM 10100
     OR (r.cashier_paid_at IS NOT NULL) IS DISTINCT FROM full_payment
     OR r.status::text IS DISTINCT FROM (CASE WHEN phase='refunded' THEN 'cancelled' ELSE 'pending' END) THEN
    RAISE EXCEPTION 'unexpected_mixed_registration';
  END IF;
  IF full_payment THEN expected:='in:bank:6100,'||expected; END IF;
  IF phase='refunded' THEN expected:=expected||',out:bank:6100,out:cash:4000'; END IF;
  SELECT string_agg(direction||':'||method||':'||amount::text,',' ORDER BY direction::text,method::text)
    INTO movements FROM public.cashier_buyin_movements
    WHERE registration_id=reg AND tournament_id=r.tournament_id AND club_id=r.club_id;
  IF movements IS DISTINCT FROM expected THEN RAISE EXCEPTION 'mixed_ledger_mismatch'; END IF;
  IF (SELECT count(*) FROM public.cashier_refund_requests
      WHERE registration_id=reg AND club_id=r.club_id AND amount=10100)
     <> (CASE WHEN phase IN ('requested','refunded') THEN 1 ELSE 0 END) THEN
    RAISE EXCEPTION 'mixed_refund_request_mismatch';
  END IF;
  facts:=private.owner_digest_source_facts_at_v3(r.club_id,business_day,'Asia/Ho_Chi_Minh',clock_timestamp());
  IF (facts#>>'{metrics,registrations,value}')::numeric IS DISTINCT FROM
       (CASE WHEN counted THEN 1 ELSE 0 END)
     OR (facts#>>'{metrics,rake_retained_vnd,value}')::numeric IS DISTINCT FROM
       (CASE WHEN counted THEN 100 ELSE 0 END)
     OR (facts#>>'{metrics,attendance,value}')::numeric IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'mixed_refund_digest_mismatch';
  END IF;
END $test$;
