\i tests/assistant/registration-digest.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 day_row public.assistant_owner_support_days; binding_id uuid; payload jsonb;
BEGIN
 SELECT * INTO STRICT day_row FROM public.assistant_owner_support_days
 WHERE club_id=a ORDER BY business_day DESC, revision DESC LIMIT 1;
 SELECT id INTO STRICT binding_id FROM public.assistant_links WHERE club_id=a;
 SELECT result INTO STRICT payload FROM public.assistant_journeys WHERE binding=binding_id AND request_id=1;
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at,result)
 VALUES(binding_id,4,'{}','{}',now(),jsonb_build_object('checked_at',day_row.report->'start',
 'orders',(SELECT jsonb_agg(item||jsonb_build_object('id',gen_random_uuid()))
 FROM jsonb_array_elements(payload->'orders') item)));
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,day_row.business_day,2,day_row.report||jsonb_build_object('revision',2));
 IF has_function_privilege('service_role','public.assistant_claim_with_registrations(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim grants'; END IF;
END $$;
