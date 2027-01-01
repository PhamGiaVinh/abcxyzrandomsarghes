-- Only the disposable cluster started by run-local.mjs.
DO $$
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture' OR
    inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 THEN RAISE EXCEPTION 'local CRM fixture required'; END IF;
END $$;
\i tests/assistant/handoff.pg17.sql
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000012_assistant_customer.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270129000090_assistant_case_followups.sql
\i supabase/pending-migrations/20270129000092_assistant_transcript_erasure.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000003'; agent uuid:='91000000-0000-4000-8000-000000000002';
 old_id uuid; new_id uuid; rid uuid:=gen_random_uuid(); job jsonb;
BEGIN
 INSERT INTO auth.users(id) VALUES(u);
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,u,422,82,now()-interval '1 hour');
 SELECT id INTO STRICT old_id FROM public.assistant_support_cases WHERE decision_key='422:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,old_id,'take');
 PERFORM public.assistant_case_action(a,old_id,'close');
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_queue_reply(a,'422:101',82,'vi','[]',true);
 job:=public.assistant_claim_reply(a,422);
 PERFORM public.assistant_finish_reply(a,'422:101',(job->>'attempt')::uuid,101);
 PERFORM public.assistant_support_decision(a,'422:102',82,102,101,'vi',true);
 RESET ROLE;
 SELECT id INTO STRICT new_id FROM public.assistant_support_cases WHERE decision_key='422:102';
 INSERT INTO public.assistant_case_inbound(event_key,case_id) VALUES('422:901',old_id),('422:902',new_id);
 INSERT INTO public.assistant_case_content VALUES('422:901','old'),('422:902','keep');
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor) VALUES(rid,old_id,agent);
 INSERT INTO public.assistant_staff_content VALUES(rid,'reply');
 UPDATE public.assistant_staff_outbox SET state='accepted',message_id=777,finished_at=now() WHERE request_id=rid;
END $$;
