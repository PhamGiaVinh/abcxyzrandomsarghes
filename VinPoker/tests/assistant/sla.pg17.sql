\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000078_assistant_sla.sql
\i supabase/pending-migrations/20270129000079_assistant_sla_destinations.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid; r jsonb; v public.assistant_sla_rules;
BEGIN
 SELECT id INTO STRICT t FROM public.assistant_support_cases WHERE decision_key='422:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_sla_rule(a,'support',NULL,NULL,NULL,NULL,NULL,NULL)->>'revision' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'initial'; END IF;
 PERFORM public.assistant_sla_rule(a,'support',0,ARRAY[1,2,3,4,5],'22:00','02:00',90,true);
 PERFORM public.assistant_sla_rule(a,'cashier',0,ARRAY[1,2,3,4,5,6,7],'00:00','00:00',5,true);
 BEGIN PERFORM public.assistant_sla_rule(a,'support',0,ARRAY[1],'22:00','02:00',1,true);
 RAISE EXCEPTION 'stale'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF public.assistant_sla_queue(a)#>>'{pending,0,due}' IS NOT NULL THEN RAISE EXCEPTION 'retroactive'; END IF;
 RESET ROLE;
 SELECT * INTO STRICT v FROM public.assistant_sla_rules WHERE dept='support';
 IF public.assistant_sla_due('2026-12-05 01:30+07',v) IS DISTINCT FROM '2026-12-07 23:00+07'::timestamptz
 OR public.assistant_sla_due('2026-12-05 00:30+07',v) IS DISTINCT FROM '2026-12-05 02:00+07'::timestamptz THEN RAISE EXCEPTION 'overnight'; END IF;
 IF public.assistant_sla_due('2026-12-04 22:00+07',v) IS DISTINCT FROM '2026-12-04 23:30+07'::timestamptz
 THEN RAISE EXCEPTION 'T446 exact opening'; END IF;
 IF public.assistant_sla_due('2026-12-05 02:00+07',v) IS DISTINCT FROM '2026-12-07 23:30+07'::timestamptz
 THEN RAISE EXCEPTION 'T447 weekend close'; END IF;
 IF public.assistant_sla_due('2026-12-05 01:59:59+07',v) IS DISTINCT FROM '2026-12-07 23:29:59+07'::timestamptz
 THEN RAISE EXCEPTION 'T448 remaining second'; END IF;
 v.enabled:=false;
 IF public.assistant_sla_due(now(),v) IS NOT NULL THEN RAISE EXCEPTION 'T449 disabled'; END IF;
 UPDATE public.assistant_sla_rules SET effective_at=now()-interval '10 days';
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_sla_rule(a,'cashier',1,ARRAY[1],'08:00','17:00',30,false);
 IF public.assistant_sla_queue(a)#>'{pending,0,destinations}' IS DISTINCT FROM '["cashier"]'::jsonb THEN RAISE EXCEPTION 'route options'; END IF;
 RESET ROLE;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 VALUES(gen_random_uuid(),t,gen_random_uuid(),now()-interval '1 hour','accepted',now()-interval '1 minute',33);
 SET LOCAL ROLE authenticated;
 IF public.assistant_sla_route(a,t,'cashier') THEN RAISE EXCEPTION 'late route'; END IF;
 RESET ROLE;
 DELETE FROM public.assistant_staff_outbox WHERE case_id=t AND message_id=33;
 SET LOCAL ROLE authenticated;
 IF NOT public.assistant_sla_route(a,t,'cashier') OR public.assistant_sla_queue(a)#>'{pending,0,destinations}' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'route not locked'; END IF;
 IF public.assistant_sla_route(a,t,'support') THEN RAISE EXCEPTION 'route overwritten'; END IF;
 r:=public.assistant_sla_queue(a);
 IF r#>>'{pending,0,revision}' IS DISTINCT FROM '1' OR r#>>'{pending,0,overdue}' IS DISTINCT FROM 'true'
 OR r#>>'{pending,0,dept}' IS DISTINCT FROM 'cashier' THEN RAISE EXCEPTION 'route or deadline %',r; END IF;
 BEGIN PERFORM public.assistant_sla_queue(gen_random_uuid()); RAISE EXCEPTION 'foreign club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=t AND assigned_to=auth.uid() AND state='assigned')
 THEN RAISE EXCEPTION 'T450 route changed responder'; END IF;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 VALUES(gen_random_uuid(),t,gen_random_uuid(),now()-interval '1 hour','accepted',now()-interval '1 minute',1);
 IF public.assistant_sla_queue(a)->'pending' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'already answered'; END IF;
END $$;
SELECT 'PASS overnight, weekend, cutoff, policy history, department, tenant and accepted receipt';
