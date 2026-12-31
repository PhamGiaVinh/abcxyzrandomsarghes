DO $$
DECLARE a uuid;
BEGIN
 IF current_database()<>'vp_ai_00' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 THEN RAISE EXCEPTION 'isolated TEST only'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 FOR n IN 1..2 LOOP
   a:=('92000000-0000-4000-8000-00000000000'||n)::uuid;
   PERFORM public.assistant_budget(a,'club',0,1000);
   PERFORM public.assistant_budget(a,'concierge',0,1000);
 END LOOP;
END $$;
CREATE TABLE public.test_selector_before AS SELECT * FROM public.assistant_faq_versions;
