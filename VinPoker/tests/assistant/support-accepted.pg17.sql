-- Only after the two-club archived owner fixture and the current day's delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002'; d date; hi timestamptz; snap jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT (r.queued_at AT TIME ZONE s.timezone)::date INTO STRICT d FROM public.assistant_replies r
 JOIN public.club_settings s ON s.club_id=r.club_id WHERE r.club_id=a AND r.event_key='422:1';
 SELECT ((d+1)+time '06:00') AT TIME ZONE timezone INTO STRICT hi FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:71',a,951,'vi','[]',true,'accepted',71,hi-interval '1 minute',hi),
       ('423:72',b,951,'vi','[]',true,'accepted',72,hi-interval '2 minutes',hi-interval '1 minute');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 snap:=public.assistant_owner_support(a,d);
 IF snap->'supportAccepted' IS DISTINCT FROM '["422:1"]'::jsonb OR snap ? 'telegramServed'
 -- The quality fixture's three replies finish the following day.
 OR snap#>'{activity,unconfirmed}' IS DISTINCT FROM '["422:71","731:1","731:2","731:3"]'::jsonb
 THEN RAISE EXCEPTION 'wrong prior support cohort'; END IF;
 RESET ROLE;
END $$;
SELECT business_day FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND report->'supportAccepted'='["422:1"]'::jsonb;
COMMIT;
