DO $$
DECLARE reg jsonb; invalid jsonb; principal text; other_id text;
BEGIN
 FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(principal,'public.assistant_bot_seat_counts(jsonb)','EXECUTE')
    OR has_function_privilege(principal,'public.assistant_claim_before_bot_seats(uuid,bigint)','EXECUTE')
    OR has_function_privilege(principal,'public.assistant_owner_claim(uuid,bigint)','EXECUTE')<>(principal='service_role')
   THEN RAISE EXCEPTION 'bot seat privilege %',principal; END IF;
 END LOOP;
 SELECT report->'registrations' INTO STRICT reg FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND revision=4;
 IF public.assistant_bot_seat_counts(reg) IS DISTINCT FROM
   '{"seated":1,"waiting":1,"review":0,"closed":0,"refunded":0}'::jsonb
 OR public.assistant_bot_seat_counts('{"created":[],"bot":[],"paid":[],"seatCheck":{"botPaid":[],"states":{}}}')
   IS DISTINCT FROM '{"seated":0,"waiting":0,"review":0,"closed":0,"refunded":0}'::jsonb
 THEN RAISE EXCEPTION 'bot paid or zero cohort'; END IF;
 SELECT key INTO STRICT other_id FROM jsonb_each_text(reg#>'{seatCheck,states}') WHERE value='review';
 FOREACH invalid IN ARRAY ARRAY[
   reg-'bot', reg-'paid', reg-'created', reg-'seatCheck',
   jsonb_set(reg,'{seatCheck,botPaid,0}',to_jsonb(other_id)),
   jsonb_set(reg,'{seatCheck,botPaid,0}',reg#>'{seatCheck,botPaid,1}'),
   jsonb_set(reg,'{created,0}',reg#>'{created,1}'),
   jsonb_set(reg,'{bot,0}',reg#>'{bot,1}'),
   jsonb_set(reg,'{paid,0}',reg#>'{paid,1}'),
   jsonb_set(reg,ARRAY['seatCheck','states',other_id],'"unknown"'),
   reg #- ARRAY['seatCheck','states',other_id],
   jsonb_set(reg,ARRAY['seatCheck','states',gen_random_uuid()::text],'"waiting"')
 ] LOOP
   IF public.assistant_bot_seat_counts(invalid) IS NOT NULL THEN RAISE EXCEPTION 'invalid cohort accepted'; END IF;
 END LOOP;
END $$;
SELECT 'PASS bot seat counts, empty cohort, wrong intersection, duplicate or unknown evidence and grants';
