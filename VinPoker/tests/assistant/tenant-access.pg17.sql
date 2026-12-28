-- Load only after the local owner scenario. All ownership changes roll back.
BEGIN;
DO $$
DECLARE
 rel regclass; actor text; n integer:=300;
 a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 owner_a uuid:='91000000-0000-4000-8000-000000000001';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 owner_b uuid:=gen_random_uuid(); ticket uuid; d date:=current_date-4;
BEGIN
 FOREACH rel IN ARRAY ARRAY[
 'public.assistant_replies','public.assistant_support_cases','public.assistant_agents',
 'public.assistant_case_events','public.assistant_case_inbound','public.assistant_case_content',
 'public.assistant_staff_outbox','public.assistant_staff_content','public.assistant_owner_support_days',
 'public.assistant_feedback_events']::regclass[] LOOP
   n:=n+1;
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=rel) THEN RAISE EXCEPTION 'T% RLS %',n,rel; END IF;
   FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     n:=n+1;
     IF has_table_privilege(actor,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(actor,rel,'SELECT,INSERT,UPDATE,REFERENCES')
     THEN RAISE EXCEPTION 'T% unexpected direct access % %',n,actor,rel; END IF;
   END LOOP;
 END LOOP;
 IF n<>340 THEN RAISE EXCEPTION 'matrix count'; END IF;
 INSERT INTO auth.users(id) VALUES(owner_b);
 UPDATE public.clubs SET owner_id=owner_b WHERE id=b AND status='approved';
 IF NOT FOUND THEN RAISE EXCEPTION 'club B unavailable'; END IF;
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE club_id=a AND decision_key='422:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 IF public.assistant_owner_support(a,d) IS NULL THEN RAISE EXCEPTION 'missing report'; END IF;
 PERFORM public.assistant_case_action(a,ticket,'return');
 PERFORM set_config('request.jwt.claim.sub',owner_b::text,true);
 IF public.assistant_inbox(b) IS NULL THEN RAISE EXCEPTION 'invalid B owner'; END IF;
 FOR n IN 341..350 LOOP
   IF n=347 THEN PERFORM set_config('request.jwt.claim.sub',agent::text,true); END IF;
   IF n=349 THEN PERFORM set_config('request.jwt.claim.sub',owner_a::text,true); END IF;
   BEGIN
     CASE n
       WHEN 341 THEN PERFORM public.assistant_owner_support(a,d);
       WHEN 342 THEN PERFORM public.assistant_inbox(a);
       WHEN 343 THEN PERFORM public.assistant_set_agent(a,agent,false);
       WHEN 344 THEN PERFORM public.assistant_case_action(a,ticket,'take');
       WHEN 345 THEN PERFORM public.assistant_case_messages(a,ticket);
       WHEN 346 THEN PERFORM public.assistant_case_action(b,ticket,'take');
       WHEN 347 THEN PERFORM public.assistant_set_agent(a,agent,true);
       WHEN 348 THEN PERFORM public.assistant_owner_support(a,d);
       WHEN 349 THEN PERFORM public.assistant_inbox(b);
       WHEN 350 THEN PERFORM public.assistant_owner_support(b,d);
     END CASE;
     RAISE EXCEPTION 'T% expected denial',n;
   EXCEPTION WHEN insufficient_privilege THEN NULL;
   END;
 END LOOP;
 -- Rotate ownership after a real assignment and a materialized report.
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF (public.assistant_inbox(a) @> jsonb_build_array(jsonb_build_object('id',ticket))) IS NOT TRUE
 THEN RAISE EXCEPTION 'missing assigned scope'; END IF;
 PERFORM public.assistant_case_action(a,ticket,'take');
 RESET ROLE;
 UPDATE public.clubs SET owner_id=owner_b WHERE id=a;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 BEGIN PERFORM public.assistant_owner_support(a,d); RAISE EXCEPTION 'former owner snapshot';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 BEGIN PERFORM public.assistant_case_messages(a,ticket); RAISE EXCEPTION 'obsolete delegation';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',owner_b::text,true);
 IF public.assistant_owner_support(a,d) IS NULL THEN RAISE EXCEPTION 'new owner snapshot'; END IF;
 IF public.assistant_inbox(b) @> jsonb_build_array(jsonb_build_object('id',ticket))
 THEN RAISE EXCEPTION 'shared owner inbox crossed clubs'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS T301-T340 private tables and T341-T350 separate owners, report, inbox and delegation';
