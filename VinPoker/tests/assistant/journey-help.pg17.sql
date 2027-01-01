\i tests/assistant/booking-owner-http.pg17.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000038_assistant_journey_help.sql
\i supabase/pending-migrations/20270129000039_assistant_journey_reply_binding.sql
\i supabase/pending-migrations/20270129000040_assistant_journey_case_rotation.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; j uuid; second_id uuid; ticket uuid; prior jsonb; m jsonb;
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 UPDATE public.assistant_links SET confirmed_at=now()-interval '2 minutes' WHERE bot=111;
 UPDATE public.assistant_journeys SET result=result||'{"status":"PARTIALLY_CONFIRMED"}' WHERE request_id IN (1,2);
 SELECT id,result INTO STRICT j,prior FROM public.assistant_journeys WHERE request_id=1;
 SELECT id INTO STRICT second_id FROM public.assistant_journeys WHERE request_id=2;
 SET LOCAL ROLE service_role;
 IF public.assistant_request_journey_help(a,111,82,j,301,302,91,sent,'vi')
 OR public.assistant_request_journey_help(a,111,81,j,301,302,91,sent-1200,'vi') THEN RAISE EXCEPTION 'scope'; END IF;
 IF NOT public.assistant_request_journey_help(a,111,81,j,301,302,91,sent,'vi')
 OR NOT public.assistant_request_journey_help(a,111,81,j,301,303,91,sent,'vi')
 OR public.assistant_request_journey_help(a,111,81,second_id,301,304,91,sent,'vi')
 THEN RAISE EXCEPTION 'replay'; END IF;
 RESET ROLE;
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE decision_key='111:302';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
 PERFORM public.assistant_case_messages(a,ticket);
 RAISE EXCEPTION 'unassigned'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.assistant_case_action(a,ticket,'take');
 m:=public.assistant_case_messages(a,ticket);
 IF jsonb_array_length(m)<>1 OR position(j::text IN (m->0->>'text'))=0
 OR position((prior#>>'{orders,2,id}') IN (m->0->>'text'))=0 OR position((prior#>>'{orders,0,id}') IN (m->0->>'text'))>0
 THEN RAISE EXCEPTION 'review items'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_request_journey_help(a,111,81,second_id,311,312,92,sent,'vi') THEN RAISE EXCEPTION 'append'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_case_inbound WHERE case_id=ticket)<>2
 OR (SELECT result FROM public.assistant_journeys WHERE id=j) IS DISTINCT FROM prior THEN RAISE EXCEPTION 'history'; END IF;
 UPDATE public.assistant_links SET revoked_at=now() WHERE bot=111;
 IF public.assistant_request_journey_help(a,111,81,j,301,302,91,sent,'vi') THEN RAISE EXCEPTION 'unlink'; END IF;
END $$;
SELECT 'PASS journey consent scope, replay, assigned case append and review-only details';
