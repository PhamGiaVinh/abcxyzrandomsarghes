\i tests/assistant/owner-http.pg17.sql
\i supabase/pending-migrations/20270129000082_assistant_support_corrections.sql
\i supabase/pending-migrations/20270129000120_assistant_owner_period.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:='2024-05-01';
 z text:='Asia/Ho_Chi_Minh'; r jsonb; lo timestamptz:=(d+time '06:00') AT TIME ZONE z;
BEGIN
 UPDATE public.club_settings SET timezone=z WHERE club_id=a;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 SELECT '998:'||n,a,CASE WHEN n=1 THEN 52 ELSE 51 END,'vi','[{"id":"hours","version":1}]',false,
 'accepted',lo-n*interval '1 day',lo-n*interval '1 day'+interval '2 seconds',n+100
 FROM generate_series(0,2) n;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_owner_period(a,d,'week'); RAISE EXCEPTION 'nonowner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.assistant_owner_period(a,d,'year'); RAISE EXCEPTION 'invalid period';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.assistant_owner_support(a,d-2);
 PERFORM public.assistant_owner_support(a,d);
 r:=public.assistant_owner_period(a,d,'week');
 IF r->'metrics' IS DISTINCT FROM 'null'::jsonb OR r#>'{sources,1,revision}' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'missing day treated as zero'; END IF;
 PERFORM public.assistant_owner_support(a,d-1);
 PERFORM public.assistant_correct_support_day(a,d-1,1,gen_random_uuid(),'source_fix');
 r:=public.assistant_owner_period(a,d,'week');
 IF r->>'from' IS DISTINCT FROM '2024-04-29' OR r#>>'{sources,1,revision}' IS DISTINCT FROM '2'
 OR r#>>'{metrics,contacts}' IS DISTINCT FROM '2' OR r#>>'{metrics,answers}' IS DISTINCT FROM '3'
 OR r#>'{metrics,rooms}' IS DISTINCT FROM 'null'::jsonb OR r#>>'{metrics,opened}' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'week %',r; END IF;
 r:=public.assistant_owner_period(a,d,'month');
 IF r->>'from' IS DISTINCT FROM '2024-05-01' OR r#>>'{metrics,contacts}' IS DISTINCT FROM '1'
 OR jsonb_array_length(r->'sources') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'month'; END IF;
 RESET ROLE;
 UPDATE public.club_settings SET timezone='Asia/Kathmandu' WHERE club_id=a;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_owner_support(a,d+1);
 IF public.assistant_owner_period(a,d+1,'month')->'metrics' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'incompatible windows'; END IF;
END $$;
SELECT 'PASS period scope, missing days, repeated account, month boundary, latest revision and timezone drift';
