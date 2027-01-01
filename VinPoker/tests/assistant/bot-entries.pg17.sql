DO $$
DECLARE reg jsonb; bad jsonb; principal text; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
BEGIN
 FOREACH principal IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(principal,'public.assistant_bot_entries(jsonb)','EXECUTE')
    OR has_function_privilege(principal,'public.assistant_claim_with_registrations(uuid,bigint)','EXECUTE')
    OR has_function_privilege(principal,'public.assistant_owner_claim(uuid,bigint)','EXECUTE')<>(principal='service_role')
   THEN RAISE EXCEPTION 'registration breakdown privilege %',principal; END IF;
 END LOOP;
 SELECT report->'registrations' INTO STRICT reg FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND revision=4;
 IF public.assistant_bot_entries(reg) IS DISTINCT FROM
   '{"initial":3,"initialPaid":2,"repeat":0,"repeatPaid":0}'::jsonb THEN RAISE EXCEPTION 'revision four'; END IF;
 reg:=jsonb_build_object('created',ARRAY[a,b,c,d],'bot',ARRAY[a,b,c],'paid',ARRAY[a,b,d],'reentries',ARRAY[b,d]);
 IF public.assistant_bot_entries(reg) IS DISTINCT FROM
   '{"initial":2,"initialPaid":1,"repeat":1,"repeatPaid":1}'::jsonb
 OR public.assistant_bot_entries(jsonb_set(reg,'{paid}',to_jsonb(ARRAY[a,c,d]))) IS DISTINCT FROM
   '{"initial":2,"initialPaid":2,"repeat":1,"repeatPaid":0}'::jsonb
 OR public.assistant_bot_entries('{"created":[],"bot":[],"reentries":[],"paid":[]}')
   IS DISTINCT FROM '{"initial":0,"initialPaid":0,"repeat":0,"repeatPaid":0}'::jsonb
 THEN RAISE EXCEPTION 'wrong registration intersections'; END IF;
 FOREACH bad IN ARRAY ARRAY[
   reg-'bot',reg-'paid',reg-'reentries',reg-'created',jsonb_set(reg,'{created,0}','null'),
   jsonb_set(reg,'{bot}',to_jsonb(ARRAY[a,a])),jsonb_set(reg,'{reentries}',to_jsonb(ARRAY[b,b])),
   jsonb_set(reg,'{paid}',to_jsonb(ARRAY[a,b,b])),jsonb_set(reg,'{created,1}',to_jsonb(a)),
   jsonb_set(reg,'{reentries,0}',to_jsonb(gen_random_uuid())),jsonb_set(reg,'{paid}','{}')
 ] LOOP
   IF public.assistant_bot_entries(bad) IS NOT NULL THEN RAISE EXCEPTION 'bad membership accepted'; END IF;
 END LOOP;
END $$;
SELECT 'PASS frozen registration intersections, manual exclusion, malformed and duplicate inputs, internal grants';
