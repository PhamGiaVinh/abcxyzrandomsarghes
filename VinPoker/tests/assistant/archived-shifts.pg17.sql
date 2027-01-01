-- The archive contains the native save and publish functions. No outbound transport.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local archive required'; END IF;
END $$;
CREATE SCHEMA vault;
CREATE VIEW vault.decrypted_secrets AS SELECT NULL::text AS name,NULL::text AS decrypted_secret WHERE false;
CREATE SCHEMA IF NOT EXISTS net;
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}',params jsonb DEFAULT '{}',
 headers jsonb DEFAULT '{}',timeout_milliseconds integer DEFAULT 1000)
 RETURNS bigint LANGUAGE sql AS 'SELECT 1::bigint';
DO $$
DECLARE
 draft jsonb:=current_setting('fixture.shift')::jsonb;
 a uuid:=(draft->>'p_club_id')::uuid; b uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid();
 planner uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); worker uuid:=(draft#>>'{p_assignments,0,dealer_id}')::uuid;
 template uuid:=(draft#>>'{p_assignments,0,template_id}')::uuid; request uuid:=gen_random_uuid();
 d date:=(draft->>'p_work_date')::date;
 early uuid:=gen_random_uuid(); next_request uuid:=gen_random_uuid();
 agenda uuid:=gen_random_uuid(); post uuid:=gen_random_uuid(); inbox jsonb;
 starts timestamptz:=(d+time '21:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 ends timestamptz:=starts+interval '6 hours'; payload jsonb; state jsonb; receipt jsonb; saved uuid;
BEGIN
 INSERT INTO auth.users(id) VALUES(manager),(planner),(outsider);
 INSERT INTO public.clubs(id,owner_id,name,region,status)
 VALUES(a,manager,'Shift TEST','TEST','approved'),(b,outsider,'Shift TEST','TEST','approved');
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh'),(b,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES(a,planner);
 INSERT INTO public.assistant_agenda_clubs VALUES(a);
 INSERT INTO public.marketing_posts(id,club_id,source_kind,body,created_by)
 VALUES(post,a,'auto_event','SECRET_TEST_BODY',planner),(gen_random_uuid(),a,'manual','TEST',planner);
 INSERT INTO public.dealers(id,club_id,user_id,full_name,status) VALUES(worker,a,NULL,'TEST dealer','active');
 INSERT INTO public.dealer_shift_templates(id,club_id,label,scheduled_start_at,scheduled_end_at)
 VALUES(template,a,'Night',starts,ends);
 payload:=draft->'p_assignments';
 IF jsonb_array_length(payload)<>1 OR payload#>>'{0,role}' IS DISTINCT FROM 'Dealer'
 OR (payload#>>'{0,scheduled_start_at}')::timestamptz IS DISTINCT FROM starts
 OR (payload#>>'{0,scheduled_end_at}')::timestamptz IS DISTINCT FROM ends
 THEN RAISE EXCEPTION 'unexpected solver output'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 PERFORM public.assistant_propose_shifts(a,d,draft->>'p_solver_version',draft->'p_params',payload,0,request);
 PERFORM public.assistant_propose_agenda(a,0,agenda,jsonb_build_array(jsonb_build_object('club_id',a,
  'name','TEST event','start_time',to_char(starts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'buy_in',0,'starting_stack',20000,'game_type','nlh','location',null)),now()+interval '1 hour');
 BEGIN PERFORM public.assistant_approval_inbox(a); RAISE EXCEPTION 'staff saw approval center';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF (public.assistant_shift_review_state(a,d)#>'{roster,0}') ? 'rest' THEN RAISE EXCEPTION 'author received reviewer context'; END IF;
 BEGIN PERFORM public.assistant_review_shifts(a,d,request,1,'approved'); RAISE EXCEPTION 'self approval';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 IF public.assistant_approval_inbox(b)->'items' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'foreign items'; END IF;
 BEGIN PERFORM public.assistant_approval_inbox(a); RAISE EXCEPTION 'foreign approval center';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_shift_review_state(a,d); RAISE EXCEPTION 'foreign shift';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 inbox:=public.assistant_approval_inbox(a);
 IF jsonb_array_length(inbox->'items') IS DISTINCT FROM 3 OR inbox::text LIKE '%SECRET_TEST_BODY%'
 OR NOT (inbox->'items' @> jsonb_build_array(
   jsonb_build_object('kind','shift','id',request,'stage','review'),
   jsonb_build_object('kind','agenda','id',agenda,'stage','review'),
   jsonb_build_object('kind','campaign','id',post,'stage','preview')))
 THEN RAISE EXCEPTION 'missing proposals'; END IF;
 PERFORM public.assistant_decide_agenda(a,agenda,1,'reject');
 BEGIN PERFORM public.assistant_publish_shifts(a,d,request,1); RAISE EXCEPTION 'unreviewed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Review reads only current same-club assignments, with fractional minutes rounded down.
 RESET ROLE;
 INSERT INTO public.dealer_shift_assignments(club_id,dealer_id,work_date,scheduled_start_at,scheduled_end_at,status)
 VALUES(a,worker,d-1,starts-interval '24 hours',starts-interval '10 hours','closed'),
       (a,worker,d+1,ends+interval '9 hours 59 minutes 59 seconds',ends+interval '18 hours','confirmed'),
       (a,worker,d+2,ends+interval '23 hours',ends+interval '29 hours','cancelled');
 SET LOCAL ROLE authenticated;
 state:=public.assistant_shift_review_state(a,d);
 IF state#>'{roster,0,rest}' IS DISTINCT FROM '{"before":600,"after":599,"overlap":false}'::jsonb
 THEN RAISE EXCEPTION 'missing reviewer rest context'; END IF;
 RESET ROLE;
 UPDATE public.dealer_shift_assignments SET status='cancelled' WHERE dealer_id=worker AND work_date=d+1;
 SET LOCAL ROLE authenticated;
 state:=public.assistant_review_shifts(a,d,request,1,'approved');
 IF state#>'{roster,0,rest}' IS DISTINCT FROM '{"before":600,"after":null,"overlap":false}'::jsonb
 THEN RAISE EXCEPTION 'stale rest after cancellation'; END IF;
 inbox:=public.assistant_approval_inbox(a);
 IF jsonb_array_length(inbox->'items')<>2 OR NOT (inbox->'items' @> jsonb_build_array(
   jsonb_build_object('kind','shift','id',request,'stage','publish')))
 THEN RAISE EXCEPTION 'wrong approval transitions'; END IF;
 IF (state->>'expires_at')::timestamptz IS DISTINCT FROM starts OR state->>'can_publish' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'deadline mismatch'; END IF;
 RESET ROLE;
 DELETE FROM public.dealer_shift_assignments WHERE dealer_id=worker AND work_date<>d;
 IF EXISTS(SELECT FROM public.dealer_schedule_runs) OR EXISTS(SELECT FROM public.dealer_shift_events)
 THEN RAISE EXCEPTION 'approved but already published'; END IF;
 -- Approve both dates before publishing either. The second date goes stale at publication.
 INSERT INTO public.dealer_shift_templates(id,club_id,label,scheduled_start_at,scheduled_end_at)
 VALUES(early,a,'Early',ends-interval '2 hours',ends+interval '4 hours');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 PERFORM public.assistant_propose_shifts(a,d+1,'fixture','{}',jsonb_build_array(jsonb_build_object(
   'dealer_id',worker,'template_id',early,'role','Dealer',
   'scheduled_start_at',ends-interval '2 hours','scheduled_end_at',ends+interval '4 hours')),0,next_request);
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 PERFORM public.assistant_review_shifts(a,d+1,next_request,1,'approved');
 receipt:=public.assistant_publish_shifts(a,d,request,1);
 saved:=(receipt->>'run_id')::uuid;
 IF public.assistant_shift_review_state(a,d+1)#>>'{roster,0,rest,overlap}' IS DISTINCT FROM 'true'
 OR (public.assistant_shift_review_state(a,d)#>'{roster,0}') ? 'rest'
 THEN RAISE EXCEPTION 'stale approved shift or published history'; END IF;
 BEGIN
   PERFORM public.assistant_publish_shifts(a,d+1,next_request,1);
   RAISE EXCEPTION 'overlap published across midnight';
 EXCEPTION WHEN serialization_failure THEN
   IF SQLERRM<>'schedule conflict' THEN RAISE; END IF;
 END;
 inbox:=public.assistant_approval_inbox(a);
 IF jsonb_array_length(inbox->'items')<>2 OR NOT (inbox->'items' @> jsonb_build_array(
   jsonb_build_object('kind','shift','id',next_request,'stage','publish'),
   jsonb_build_object('kind','campaign','id',post,'stage','preview')))
 THEN RAISE EXCEPTION 'wrong queue after schedule conflict'; END IF;
 IF receipt IS DISTINCT FROM public.assistant_publish_shifts(a,d,request,1)
 OR receipt IS DISTINCT FROM public.assistant_shift_review_state(a,d)->'publication'
 THEN RAISE EXCEPTION 'receipt mismatch'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_shift_publications)<>1
 OR (SELECT count(*) FROM public.dealer_schedule_runs)<>1
 OR (SELECT count(*) FROM public.dealer_shift_assignments)<>1
 OR (SELECT count(*) FROM public.dealer_shift_events)<>1
 OR NOT EXISTS(SELECT FROM public.dealer_schedule_runs r
 JOIN public.dealer_shift_assignments x ON x.run_id=r.id AND x.club_id=r.club_id
 JOIN public.dealer_shift_events e ON e.assignment_id=x.id AND e.club_id=x.club_id AND e.dealer_id=x.dealer_id
 WHERE r.id=saved AND r.club_id=a AND r.work_date=d AND x.work_date=d AND x.dealer_id=worker
 AND x.scheduled_start_at=starts AND x.scheduled_end_at=ends AND r.generated_by=manager
 AND r.status='published' AND x.status='published' AND e.event_type='shift_published')
 THEN RAISE EXCEPTION 'native publication mismatch'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS current rest before and after, cancellation, overlap, author and published history excluded';
SELECT 'PASS approved next-day overlap rejected at publication, original run and one receipt retained';
SELECT 'PASS automatic shift draft excludes overlapping slot and publishes only the overnight assignment';
SELECT 'PASS native shift approval, overnight deadline, two clubs, single published assignment and event on replay';
SELECT 'PASS owner approval inbox, three workflows, isolated clubs, no message body, rejection and publication';
\i supabase/pending-migrations/ROLLBACK_20270130000039_assistant_approval_inbox.sql
DO $$ BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['authenticated','service_role','anon']) role_name
  WHERE has_function_privilege(role_name,'public.assistant_approval_inbox(uuid)','EXECUTE'))
 THEN RAISE EXCEPTION 'approval inbox rollback'; END IF;
END $$;
