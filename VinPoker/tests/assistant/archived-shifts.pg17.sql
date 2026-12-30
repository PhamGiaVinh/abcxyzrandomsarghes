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
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid();
 planner uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid();
 template uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); d date:=current_date+3;
 starts timestamptz:=(d+time '21:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 ends timestamptz:=starts+interval '6 hours'; payload jsonb; state jsonb; receipt jsonb; saved uuid;
BEGIN
 INSERT INTO auth.users(id) VALUES(manager),(planner),(outsider);
 INSERT INTO public.clubs(id,owner_id,name,region,status)
 VALUES(a,manager,'Shift TEST','TEST','approved'),(b,outsider,'Shift TEST','TEST','approved');
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh'),(b,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES(a,planner);
 INSERT INTO public.dealers(id,club_id,user_id,full_name,status) VALUES(worker,a,NULL,'TEST dealer','active');
 INSERT INTO public.dealer_shift_templates(id,club_id,label,scheduled_start_at,scheduled_end_at)
 VALUES(template,a,'Night',starts,ends);
 payload:=jsonb_build_array(jsonb_build_object('dealer_id',worker,'template_id',template,'role','Dealer',
   'scheduled_start_at',starts,'scheduled_end_at',ends));
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 PERFORM public.assistant_propose_shifts(a,d,'fixture','{}',payload,0,request);
 BEGIN PERFORM public.assistant_review_shifts(a,d,request,1,'approved'); RAISE EXCEPTION 'self approval';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.assistant_shift_review_state(a,d); RAISE EXCEPTION 'foreign shift';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 BEGIN PERFORM public.assistant_publish_shifts(a,d,request,1); RAISE EXCEPTION 'unreviewed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 state:=public.assistant_review_shifts(a,d,request,1,'approved');
 IF (state->>'expires_at')::timestamptz IS DISTINCT FROM starts OR state->>'can_publish' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'deadline mismatch'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.dealer_schedule_runs) OR EXISTS(SELECT FROM public.dealer_shift_events)
 THEN RAISE EXCEPTION 'approved but already published'; END IF;
 SET LOCAL ROLE authenticated;
 receipt:=public.assistant_publish_shifts(a,d,request,1);
 saved:=(receipt->>'run_id')::uuid;
 IF receipt IS DISTINCT FROM public.assistant_publish_shifts(a,d,request,1)
 OR receipt IS DISTINCT FROM public.assistant_shift_review_state(a,d)->'publication'
 THEN RAISE EXCEPTION 'receipt mismatch'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.dealer_schedule_runs)<>1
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
SELECT 'PASS native shift approval, overnight deadline, two clubs, single published assignment and event on replay';
