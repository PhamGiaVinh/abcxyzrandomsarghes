\i tests/assistant/handoff.pg17.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
INSERT INTO public.club_settings(club_id,timezone) VALUES
 ('92000000-0000-4000-8000-000000000001','Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
\i supabase/migrations/20270129000013_assistant_owner_support.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 d date:=current_date-4; start_at timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 r jsonb; t uuid; agent uuid:='91000000-0000-4000-8000-000000000002';
BEGIN
 SELECT id INTO STRICT t FROM public.assistant_support_cases WHERE decision_key='422:2';
 UPDATE public.assistant_support_cases SET opened_at=start_at WHERE id=t;
 UPDATE public.assistant_support_cases SET opened_at=start_at-interval '1 day',closed_at=start_at+interval '2 hours' WHERE decision_key='411:2';
 UPDATE public.assistant_staff_outbox SET queued_at=start_at,claimed_at=start_at,finished_at=start_at+interval '1 minute' WHERE state='unknown';
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
 VALUES(t,agent,'take',start_at+interval '1 hour'),(t,agent,'return',start_at+interval '23 hours');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
 PERFORM public.assistant_owner_support(a,d);
 RAISE EXCEPTION 'cashier read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
 PERFORM public.assistant_owner_support(b,d);
 RAISE EXCEPTION 'missing zone'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.assistant_owner_support(a,current_date+1);
 RAISE EXCEPTION 'future'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.assistant_owner_support(a,d);
 IF r IS NULL OR NOT (r @> '{"opened":1,"closed":1,"backlog":1,"waiting":1,"assigned":0,"oldestWaitingSeconds":3600}'::jsonb)
 OR r->'sources'->'opened' IS DISTINCT FROM jsonb_build_array(t)
 OR jsonb_array_length(r->'sources'->'uncertainStaff')<1
 OR r->>'uncertainStaff' IS NULL OR r::text LIKE '%chat_id%' THEN RAISE EXCEPTION 'support counts'; END IF;
 IF (public.assistant_owner_support(a,d-1)->>'opened')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'cutoff'; END IF;
 PERFORM public.assistant_case_action(a,t,'take');
 IF public.assistant_owner_support(a,d) IS DISTINCT FROM r THEN RAISE EXCEPTION 'snapshot drift'; END IF;
 IF has_table_privilege('authenticated','public.assistant_owner_support_days','SELECT') THEN RAISE EXCEPTION 'table access'; END IF;
END $$;
SELECT 'PASS owner-only support snapshot, missing zone, cutoff, backlog, uncertainty and source IDs';
