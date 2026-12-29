-- Load only after the local owner scenario. All ownership changes roll back.
BEGIN;
CREATE TEMP TABLE tenant_checks(n int PRIMARY KEY, probe text NOT NULL, observed text NOT NULL);
GRANT INSERT ON tenant_checks TO authenticated;
DO $$
DECLARE
 rel regclass; actor text; n integer:=300;
 modern boolean:=to_regprocedure('public.assistant_case_action(uuid,uuid,text,text)') IS NOT NULL;
 rev text; first_take text; req uuid:=gen_random_uuid(); row_data jsonb;
 probes text[]:=ARRAY['owner B reads A report','owner B reads A inbox','owner B revokes A agent',
   'owner B takes A ticket','owner B reads A thread','owner B takes A ticket under B',
   'agent grants self access','agent reads owner report','owner A reads B inbox','owner A reads B report'];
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
   INSERT INTO tenant_checks VALUES(n,rel::text,'RLS enabled');
   FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
     n:=n+1;
     IF has_table_privilege(actor,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(actor,rel,'SELECT,INSERT,UPDATE,REFERENCES')
     THEN RAISE EXCEPTION 'T% unexpected direct access % %',n,actor,rel; END IF;
     INSERT INTO tenant_checks VALUES(n,rel::text||' / '||actor,'no direct table or column grants');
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
 IF modern THEN
   IF has_function_privilege('authenticated','public.assistant_apply_case_action(uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.assistant_inbox_before_revision(uuid)','EXECUTE')
     OR to_regprocedure('public.assistant_case_action(uuid,uuid,text)') IS NOT NULL
   THEN RAISE EXCEPTION 'obsolete handoff API'; END IF;
   SELECT v->>'actionRevision' INTO STRICT first_take FROM jsonb_array_elements(public.assistant_inbox(a)) v
   WHERE v->>'id'=ticket::text;
   PERFORM public.assistant_case_action(a,ticket,'return',first_take);
   SELECT v->>'actionRevision' INTO STRICT rev FROM jsonb_array_elements(public.assistant_inbox(a)) v
   WHERE v->>'id'=ticket::text AND v->>'state'='waiting';
 ELSE
   PERFORM public.assistant_case_action(a,ticket,'return');
 END IF;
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
       WHEN 344 THEN
         IF modern THEN PERFORM public.assistant_case_action(a,ticket,'take',rev);
         ELSE PERFORM public.assistant_case_action(a,ticket,'take'); END IF;
       WHEN 345 THEN PERFORM public.assistant_case_messages(a,ticket);
       WHEN 346 THEN
         IF modern THEN PERFORM public.assistant_case_action(b,ticket,'take',rev);
         ELSE PERFORM public.assistant_case_action(b,ticket,'take'); END IF;
       WHEN 347 THEN PERFORM public.assistant_set_agent(a,agent,true);
       WHEN 348 THEN PERFORM public.assistant_owner_support(a,d);
       WHEN 349 THEN PERFORM public.assistant_inbox(b);
       WHEN 350 THEN PERFORM public.assistant_owner_support(b,d);
     END CASE;
     RAISE EXCEPTION 'T% expected denial',n;
   EXCEPTION WHEN insufficient_privilege THEN
     INSERT INTO tenant_checks VALUES(n,probes[n-340],SQLSTATE);
   END;
 END LOOP;
 -- Rotate ownership after a real assignment and a materialized report.
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF (public.assistant_inbox(a) @> jsonb_build_array(jsonb_build_object('id',ticket))) IS NOT TRUE
 THEN RAISE EXCEPTION 'missing assigned scope'; END IF;
 IF modern THEN
   PERFORM public.assistant_case_action(a,ticket,'take',rev);
   SELECT v INTO STRICT row_data FROM jsonb_array_elements(public.assistant_inbox(a)) v WHERE v->>'id'=ticket::text;
   rev:=row_data->>'actionRevision';
   IF public.assistant_classify_case(a,ticket,'complaint',row_data->>'categoryRevision') IS NOT TRUE
     OR public.assistant_staff_send(a,ticket,req,'TEST before transfer',rev) IS DISTINCT FROM 'queued'
   THEN RAISE EXCEPTION 'delegated work'; END IF;
   PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
   SELECT v INTO STRICT row_data FROM jsonb_array_elements(public.assistant_inbox(a)) v WHERE v->>'id'=ticket::text;
   IF row_data->>'actionRevision' IS DISTINCT FROM rev OR row_data ?| ARRAY['category','categoryRevision']
   THEN RAISE EXCEPTION 'owner handoff metadata'; END IF;
   BEGIN
     PERFORM public.assistant_case_action(a,ticket,'return',first_take);
     RAISE EXCEPTION 'obsolete return succeeded' USING ERRCODE='22023';
   EXCEPTION WHEN raise_exception THEN
     IF SQLERRM <> 'refresh ticket' THEN RAISE; END IF;
   END;
 ELSE
   PERFORM public.assistant_case_action(a,ticket,'take');
 END IF;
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
 IF modern THEN
   PERFORM set_config('request.jwt.claim.sub',agent::text,true);
   BEGIN PERFORM public.assistant_case_action(a,ticket,'close',rev); RAISE EXCEPTION 'revoked close';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   BEGIN PERFORM public.assistant_staff_send(a,ticket,gen_random_uuid(),'TEST after transfer',rev);
     RAISE EXCEPTION 'revoked send';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RESET ROLE;
   SET LOCAL ROLE service_role;
   IF public.assistant_claim_staff_reply(a,422) IS DISTINCT FROM '{"state":"suppressed"}'::jsonb
   THEN RAISE EXCEPTION 'obsolete queued reply'; END IF;
   RESET ROLE;
   IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=req AND state='suppressed')
   THEN RAISE EXCEPTION 'missing suppression receipt'; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',owner_b::text,true);
   PERFORM public.assistant_case_action(a,ticket,'return',rev);
 END IF;
 IF public.assistant_inbox(b) @> jsonb_build_array(jsonb_build_object('id',ticket))
 THEN RAISE EXCEPTION 'shared owner inbox crossed clubs'; END IF;
END $$;
RESET ROLE;
\if :{?current_handoff}
DO $$ BEGIN
 IF to_regprocedure('public.assistant_case_action(uuid,uuid,text,text)') IS NULL
 THEN RAISE EXCEPTION 'missing revisioned handoff contract'; END IF;
END $$;
SELECT 'TENANT=' || jsonb_agg(to_jsonb(t) ORDER BY n)::text FROM tenant_checks t;
\endif
ROLLBACK;
SELECT 'PASS T301-T340 private tables and T341-T350 separate owners, report, inbox and delegation';
