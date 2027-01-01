\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000078_assistant_sla.sql
\i supabase/pending-migrations/20270129000079_assistant_sla_destinations.sql
\i supabase/pending-migrations/20270130000022_assistant_open_departments.sql
\i supabase/pending-migrations/20270130000023_assistant_unknown_staff.sql
BEGIN;
\i tests/assistant/support-checks.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid; assignee uuid; r jsonb; v public.assistant_sla_rules;
BEGIN
 SELECT id,assigned_to INTO STRICT t,assignee FROM public.assistant_support_cases WHERE decision_key='422:2';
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
 PERFORM pg_temp.support_check(446,'exact opening due in Asia/Ho_Chi_Minh',
   to_jsonb(public.assistant_sla_due('2026-12-04 22:00+07',v) AT TIME ZONE 'Asia/Ho_Chi_Minh'),
   to_jsonb(timestamp '2026-12-04 23:30'));
 PERFORM pg_temp.support_check(447,'weekend close due in Asia/Ho_Chi_Minh',
   to_jsonb(public.assistant_sla_due('2026-12-05 02:00+07',v) AT TIME ZONE 'Asia/Ho_Chi_Minh'),
   to_jsonb(timestamp '2026-12-07 23:30'));
 PERFORM pg_temp.support_check(448,'remaining second due in Asia/Ho_Chi_Minh',
   to_jsonb(public.assistant_sla_due('2026-12-05 01:59:59+07',v) AT TIME ZONE 'Asia/Ho_Chi_Minh'),
   to_jsonb(timestamp '2026-12-07 23:29:59'));
 v.enabled:=false;
 PERFORM pg_temp.support_check(449,'deadline exists when disabled',to_jsonb(public.assistant_sla_due(now(),v) IS NOT NULL),'false');
 UPDATE public.assistant_sla_rules SET effective_at=now()-interval '10 days';
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_sla_rule(a,'cashier',1,ARRAY[1],'08:00','17:00',30,false);
 IF public.assistant_sla_queue(a)#>'{pending,0,destinations}' IS DISTINCT FROM '["cashier"]'::jsonb THEN RAISE EXCEPTION 'route options'; END IF;
 RESET ROLE;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 VALUES(gen_random_uuid(),t,gen_random_uuid(),now()-interval '1 hour','accepted',now()-interval '1 minute',33);
 SET LOCAL ROLE authenticated;
 IF public.assistant_sla_route(a,t,'cashier') IS DISTINCT FROM false THEN RAISE EXCEPTION 'late route'; END IF;
 RESET ROLE;
 DELETE FROM public.assistant_staff_outbox WHERE case_id=t AND message_id=33;
 SET LOCAL ROLE authenticated;
 IF public.assistant_sla_route(a,t,'cashier') IS DISTINCT FROM true OR public.assistant_sla_queue(a)#>'{pending,0,destinations}' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'route not locked'; END IF;
 IF public.assistant_sla_route(a,t,'support') IS DISTINCT FROM false THEN RAISE EXCEPTION 'route overwritten'; END IF;
 r:=public.assistant_sla_queue(a);
 IF r#>>'{openCases,0,id}' IS DISTINCT FROM t::text OR r#>>'{openCases,0,dept}' IS DISTINCT FROM 'cashier'
 OR r#>>'{openCases,0,state}' IS DISTINCT FROM 'assigned' OR r#>'{openCases,0,first_at}' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'missing open assigned cashier'; END IF;
 IF r#>>'{pending,0,revision}' IS DISTINCT FROM '1' OR r#>>'{pending,0,overdue}' IS DISTINCT FROM 'true'
 OR r#>>'{pending,0,dept}' IS DISTINCT FROM 'cashier' THEN RAISE EXCEPTION 'route or deadline %',r; END IF;
 BEGIN PERFORM public.assistant_sla_queue(gen_random_uuid()); RAISE EXCEPTION 'foreign club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM pg_temp.support_check(450,'route preserves original responder',
   (SELECT jsonb_build_object('same',assigned_to=assignee AND assigned_to=auth.uid(),'state',state,
     'department',r#>>'{pending,0,dept}') FROM public.assistant_support_cases WHERE id=t),
   '{"same":true,"state":"assigned","department":"cashier"}');
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 VALUES(gen_random_uuid(),t,gen_random_uuid(),now()-interval '1 hour','accepted',now()-interval '1 minute',1);
 r:=public.assistant_sla_queue(a);
 IF r->'openCases' IS DISTINCT FROM (SELECT jsonb_build_array(jsonb_build_object(
   'id',id,'opened_at',opened_at,'state','assigned','dept','cashier','first_at',now()-interval '1 minute'))
   FROM public.assistant_support_cases WHERE id=t) THEN RAISE EXCEPTION 'answered open cashier or extra data %',r; END IF;
 IF r->'pending' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'already answered'; END IF;
 IF r->'unknownStaff' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'accepted classified unknown'; END IF;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at)
 SELECT gen_random_uuid(),t,assignee,now()-interval '1 minute',s,
   CASE WHEN s='queued' THEN NULL ELSE now()-interval '1 second' END
 FROM unnest(ARRAY['unknown','unknown','suppressed','queued']) s;
 r:=public.assistant_sla_queue(a);
 IF jsonb_array_length(r->'unknownStaff') IS DISTINCT FROM 2 OR r->'pending' IS DISTINCT FROM '[]'::jsonb
 OR r->'unknownStaff' IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object('ticket',t,'request',request_id,'at',finished_at)
   ORDER BY request_id) FROM public.assistant_staff_outbox WHERE case_id=t AND state='unknown')
 THEN RAISE EXCEPTION 'uncertain sends must keep their request and case'; END IF;
 UPDATE public.assistant_support_cases SET state='closed',closed_at=clock_timestamp(),assigned_to=NULL WHERE id=t;
 IF public.assistant_sla_queue(a)->'unknownStaff' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'closed case exposed'; END IF;
END $$;
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS overnight, weekend, cutoff, policy history, department, tenant and accepted receipt';
\i supabase/pending-migrations/ROLLBACK_20270130000023_assistant_unknown_staff.sql
\i supabase/pending-migrations/ROLLBACK_20270130000022_assistant_open_departments.sql
