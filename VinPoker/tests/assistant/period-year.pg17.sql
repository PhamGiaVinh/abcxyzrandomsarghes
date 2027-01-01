-- Synthetic year, local archived schema only. No provider or outbound queue.
BEGIN;
DO $$
DECLARE a uuid; u uuid; d date; r jsonb; locales text[]:=ARRAY['vi','en','zh-CN','ja','ko','th'];
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_cron','pg_net'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT id,owner_id INTO STRICT a,u FROM public.clubs;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 IF EXISTS(SELECT FROM public.assistant_owner_support_days
   WHERE business_day BETWEEN date '2024-01-01' AND date '2024-12-31')
 THEN RAISE EXCEPTION 'expected unused test year'; END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 SELECT '884:'||(n*6+i),a,81000+i,locales[i],'[{"id":"hours","version":1}]',false,'accepted',
   stamp,stamp+interval '1 second',n*6+i
 FROM generate_series(0,365) n CROSS JOIN generate_series(1,6) i
 CROSS JOIN LATERAL (SELECT (date '2024-01-01'+n+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS stamp) t;
 INSERT INTO public.assistant_feedback_events(event_key,kind,value,received_at)
 SELECT event_key,'resolution',1,finished_at+interval '1 second'
 FROM public.assistant_replies WHERE club_id=a AND event_key LIKE '884:%';
 INSERT INTO public.assistant_request_intake(event_key)
 SELECT event_key FROM public.assistant_replies WHERE club_id=a AND event_key LIKE '884:%';
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 SET LOCAL ROLE authenticated;
 FOR n IN 0..365 LOOP
   d:=date '2024-01-01'+n;
   r:=public.assistant_owner_support(a,d);
   IF (SELECT count(*) FROM jsonb_object_keys(r->'verifiedCases'))<>6 OR r->>'revision' IS DISTINCT FROM '1'
   THEN RAISE EXCEPTION 'unexpected eligible cases on %',d; END IF;
 END LOOP;
 RESET ROLE;
 INSERT INTO public.assistant_verified_work(case_id,kind,complexity,handling,rework,actor)
 SELECT v.id,'faq',1,CASE WHEN x.locale='th' THEN 180 ELSE 30 END,10,u
 FROM public.assistant_verified_cases v JOIN public.assistant_replies x USING(event_key)
 WHERE x.club_id=a AND x.event_key LIKE '884:%';
 -- Per-language median 100.5+i across 30 samples. Signed total 234 s/day.
 INSERT INTO public.assistant_work_samples(club_id,sample_id,kind,locale,complexity,worked_on,seconds,actor)
 SELECT a,gen_random_uuid(),'faq',locales[i],1,date '2024-01-01'-n,85+n+i,u
 FROM generate_series(1,30) n CROSS JOIN generate_series(1,6) i;
END $$;
COMMIT;
