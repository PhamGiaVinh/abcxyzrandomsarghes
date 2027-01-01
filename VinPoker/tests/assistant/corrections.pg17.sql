\i supabase/pending-migrations/20270129000082_assistant_support_corrections.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001';
 third jsonb; ticket uuid; previous uuid; hi timestamptz; lo timestamptz;
 d date:=current_date-4; orig jsonb; revised jsonb; req uuid:=gen_random_uuid();
BEGIN
 SELECT report INTO STRICT orig FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d;
 ticket:=(orig#>>'{sources,waiting,0}')::uuid;
 previous:=(orig#>>'{sources,closed,0}')::uuid;
 hi:=(orig->>'endExclusive')::timestamptz;
 lo:=(orig->>'start')::timestamptz;
 IF jsonb_array_length(orig->'assignments') IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'original assignment count'; END IF;
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at) VALUES
 (previous,u,'take',lo-interval '1 second'),
 (previous,u,'close',lo+interval '2 hours'),
 (ticket,u,'take',hi-interval '1 minute'),
 (ticket,u,'return',hi-interval '1 minute'),
 (ticket,u,'take',hi);
 INSERT INTO public.assistant_owner_deliveries(club_id,business_day,revision,binding,bot,state)
 SELECT a,d,1,id,222,'unknown' FROM public.assistant_links WHERE club_id=a;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing owner link'; END IF;
 UPDATE public.club_settings SET timezone='Pacific/Kiritimati' WHERE club_id=a;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES('993:1',a,95,'vi','[]',true,'accepted',(orig->>'start')::timestamptz,(orig->>'start')::timestamptz,87);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_correct_support_day(a,d,1,req,'late_event'); RAISE EXCEPTION 'staff correction';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_support_version(a,d,1); RAISE EXCEPTION 'staff history';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 revised:=public.assistant_correct_support_day(a,d,1,req,'late_event');
 IF jsonb_array_length(revised->'assignments') IS DISTINCT FROM 6
 OR revised#>>'{assignments,0,carried}' IS DISTINCT FROM 'true'
 OR revised#>>'{assignments,0,ticket}' IS DISTINCT FROM previous::text
 OR revised#>>'{assignments,2,action}' IS DISTINCT FROM 'close'
 OR revised#>>'{assignments,4,action}' IS DISTINCT FROM 'take'
 OR revised#>>'{assignments,4,actor}' IS DISTINCT FROM u::text
 OR revised#>>'{assignments,5,action}' IS DISTINCT FROM 'return'
 OR revised#>>'{assignments,5,ticket}' IS DISTINCT FROM ticket::text
 THEN RAISE EXCEPTION 'wrong assignment history %',revised->'assignments'; END IF;
 IF revised->>'revision' IS DISTINCT FROM '2' OR revised->>'timezone' IS DISTINCT FROM orig->>'timezone'
 OR revised#>'{activity,offers}' IS DISTINCT FROM '["882:2","993:1"]'::jsonb
 OR revised->'sources' IS DISTINCT FROM orig->'sources'
 OR public.assistant_support_version(a,d,1) IS DISTINCT FROM orig
 OR public.assistant_owner_support(a,d) IS DISTINCT FROM revised
 OR public.assistant_correct_support_day(a,d,1,req,'late_event') IS DISTINCT FROM revised
 THEN RAISE EXCEPTION 'revision evidence'; END IF;
 BEGIN PERFORM public.assistant_correct_support_day(a,d,1,req,'source_fix'); RAISE EXCEPTION 'changed replay';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'source_fix'); RAISE EXCEPTION 'stale';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 RESET ROLE;
 INSERT INTO public.assistant_owner_deliveries(club_id,business_day,revision,binding,bot)
 SELECT a,d,2,id,222 FROM public.assistant_links WHERE club_id=a ON CONFLICT DO NOTHING;
 IF FOUND THEN RAISE EXCEPTION 'repeat delivery'; END IF;
 IF (SELECT count(*) FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=d)<>2
 OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days WHERE club_id=a AND correction_request=req AND corrected_by=u)
 THEN RAISE EXCEPTION 'audit'; END IF;
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
 VALUES(ticket,'91000000-0000-4000-8000-000000000002','take',hi-interval '1 microsecond');
 SET LOCAL ROLE authenticated;
 third:=public.assistant_correct_support_day(a,d,2,gen_random_uuid(),'reconciliation');
 IF third#>'{sources,assigned}' IS DISTINCT FROM jsonb_build_array(ticket)
 OR third#>'{sources,waiting}' IS DISTINCT FROM '[]'::jsonb
 OR third->>'backlog' IS DISTINCT FROM '1'
 OR jsonb_array_length(third->'assignments') IS DISTINCT FROM 7
 OR third#>>'{assignments,6,actor}' IS DISTINCT FROM '91000000-0000-4000-8000-000000000002'
 OR third#>>'{assignments,6,action}' IS DISTINCT FROM 'take'
 OR public.assistant_support_version(a,d,2) IS DISTINCT FROM revised
 THEN RAISE EXCEPTION 'late reassignment or historical drift'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS correction history, frozen window, retry, stale version and unknown delivery';
