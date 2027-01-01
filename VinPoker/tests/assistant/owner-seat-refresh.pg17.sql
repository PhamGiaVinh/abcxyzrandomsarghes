BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; snap record; latest jsonb;
 seated text; waiting text; principal text;
BEGIN
 FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(principal,'public.assistant_paid_seat_summary(uuid,jsonb)','EXECUTE')
   OR has_function_privilege(principal,'public.assistant_owner_paid_seats(uuid,date,integer)','EXECUTE')<>(principal='authenticated')
   THEN RAISE EXCEPTION 'unexpected seat privilege %',principal; END IF;
 END LOOP;
 SELECT business_day,report INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND revision=4;
 SELECT key INTO STRICT seated FROM jsonb_each_text(snap.report#>'{registrations,seatCheck,states}') WHERE value='seated';
 SELECT key INTO STRICT waiting FROM jsonb_each_text(snap.report#>'{registrations,seatCheck,states}') WHERE value='waiting';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_owner_paid_seats(a,snap.business_day,4); RAISE EXCEPTION 'foreign owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_paid_seats(a,snap.business_day,99) IS NOT NULL
 OR public.assistant_owner_paid_seats(a,snap.business_day,3) IS NOT NULL THEN RAISE EXCEPTION 'missing evidence'; END IF;
 latest:=public.assistant_owner_paid_seats(a,snap.business_day,4);
 IF latest-'asOf' IS DISTINCT FROM jsonb_build_object('club',a,'day',snap.business_day,'revision',4,
    'states',snap.report#>'{registrations,seatCheck,states}') OR latest->>'asOf' IS NULL
 THEN RAISE EXCEPTION 'scope or snapshot mismatch'; END IF;
 RESET ROLE;
 UPDATE public.table_sessions SET closed_at=now() WHERE club_id=a;
 UPDATE public.tournaments SET status='cancelled' WHERE id=(SELECT tournament_id FROM public.tournament_registrations WHERE id=waiting::uuid);
 SET LOCAL ROLE authenticated;
 latest:=public.assistant_owner_paid_seats(a,snap.business_day,4);
 IF latest->'states' IS DISTINCT FROM jsonb_set(jsonb_set(snap.report#>'{registrations,seatCheck,states}',
   ARRAY[seated],'"review"'),ARRAY[waiting],'"closed"') THEN RAISE EXCEPTION 'wrong current status'; END IF;
 RESET ROLE;
 IF (SELECT report FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=snap.business_day AND revision=4)
 IS DISTINCT FROM snap.report THEN RAISE EXCEPTION 'modified original'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS Owner live seat check, frozen paid cohort, wrong owner, missing revision, session and tournament closure';
