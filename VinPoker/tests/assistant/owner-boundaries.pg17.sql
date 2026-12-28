-- Expected UTC endpoints are literals independent of the report conversion.
CREATE TEMP TABLE owner_windows(n int PRIMARY KEY, original jsonb, following jsonb, reread jsonb);
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 z record; lo timestamptz; hi timestamptz; r jsonb; tomorrow jsonb; again jsonb;
 src jsonb:='[{"id":"hours","version":1}]';
BEGIN
 FOR z IN SELECT * FROM (VALUES
 (391,'Asia/Ho_Chi_Minh','2024-01-02','2024-01-01 23:00Z',24),
 (399,'Asia/Kathmandu','2024-01-02','2024-01-02 00:15Z',24),
 (407,'Pacific/Kiritimati','2024-01-02','2024-01-01 16:00Z',24),
 (415,'America/New_York','2024-03-09','2024-03-09 11:00Z',23),
 (423,'America/New_York','2024-11-02','2024-11-02 10:00Z',25)
 ) AS cases(n,zone_name,day_key,utc_start,hours) LOOP
 BEGIN
   lo:=z.utc_start::timestamptz;
   hi:=lo+make_interval(hours=>z.hours);
   UPDATE public.club_settings SET timezone=z.zone_name WHERE club_id=a;
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited)
   VALUES
   ('991:1',a,51,'vi',src,false,'accepted',lo,lo+interval '1 second',101,true),
   ('991:2',a,51,'vi',src,false,'accepted',lo+interval '1 hour',lo+interval '1 hour 4 seconds',102,true),
   ('991:3',a,52,'en','[]',true,'accepted',hi-interval '1 microsecond',hi,103,NULL),
   ('991:4',a,53,'th',src,false,'accepted',hi,hi+interval '1 second',104,true),
   ('991:5',a,54,'ja',src,false,'accepted',lo-interval '1 second',lo,105,true),
   ('992:1',b,51,'vi',src,false,'accepted',lo,lo+interval '1 second',106,true);
   INSERT INTO public.assistant_feedback_events VALUES
   ('991:1','resolution',1,lo+interval '2 seconds'),('991:1','rating',5,hi-interval '1 microsecond'),
   ('991:2','resolution',0,hi),('991:2','rating',1,hi),
   ('991:5','rating',2,lo),('992:1','rating',1,lo+interval '3 seconds');
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
   r:=public.assistant_owner_support(a,z.day_key::date);
   IF (r->>'start')::timestamptz IS DISTINCT FROM lo OR (r->>'endExclusive')::timestamptz IS DISTINCT FROM hi
   THEN RAISE EXCEPTION 'T% window %',z.n,z.zone_name; END IF;
   IF r#>'{activity,contacts}' IS DISTINCT FROM '["991:1","991:3"]'::jsonb
   THEN RAISE EXCEPTION 'T% distinct peers',z.n+1; END IF;
   IF r#>'{activity,answers}' IS DISTINCT FROM '["991:1","991:2"]'::jsonb
   OR r#>'{activity,unconfirmed}' IS DISTINCT FROM '["991:3"]'::jsonb
   THEN RAISE EXCEPTION 'T% answer cutoff',z.n+2; END IF;
   IF r->'quality' IS DISTINCT FROM '{"vi":{"answers":2,"offers":0,"clarifications":0,"resolved":1,"unresolved":0,"medianMs":2500,"timed":2,"events":["991:1","991:2"]}}'::jsonb
   THEN RAISE EXCEPTION 'T% language timing',z.n+3; END IF;
   IF r->'invitations' IS DISTINCT FROM '{"sent":["991:1","991:2","991:5"],"unknown":[],"confirmed":["991:1"],"unresolved":[],"rated":["991:1","991:5"]}'::jsonb
   THEN RAISE EXCEPTION 'T% sent cohort',z.n+4; END IF;
   IF r->'feedback' IS DISTINCT FROM '{"resolved":["991:1"],"unresolved":[],"ratings":{"991:1":5,"991:5":2},"csat":3.5}'::jsonb
   THEN RAISE EXCEPTION 'T% feedback cohort',z.n+5; END IF;
   tomorrow:=public.assistant_owner_support(a,z.day_key::date+1);
   IF tomorrow#>'{activity,contacts}' IS DISTINCT FROM '["991:4"]'::jsonb
   OR tomorrow->'feedback' IS DISTINCT FROM '{"resolved":[],"unresolved":["991:2"],"ratings":{"991:2":1},"csat":1}'::jsonb
   THEN RAISE EXCEPTION 'T% next day attribution',z.n+6; END IF;
   RESET ROLE;
   INSERT INTO public.assistant_feedback_events VALUES ('991:5','resolution',0,lo+interval '2 hours');
   SET LOCAL ROLE authenticated;
   again:=public.assistant_owner_support(a,z.day_key::date);
   IF again IS DISTINCT FROM r
   THEN RAISE EXCEPTION 'T% immutable snapshot',z.n+7; END IF;
   RAISE SQLSTATE 'ZX004';
 EXCEPTION WHEN SQLSTATE 'ZX004' THEN
   INSERT INTO owner_windows VALUES(z.n,r,tomorrow,again);
 END;
 END LOOP;
END $$;
SELECT 'PASS T391-T430 owner events, distinct peers, feedback, local cutoff and immutable snapshots';
