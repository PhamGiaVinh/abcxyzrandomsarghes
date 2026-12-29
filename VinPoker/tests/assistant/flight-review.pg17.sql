-- Run inside the disposable PG17 archive immediately after flight-close-race.
BEGIN;
DO $$
DECLARE cid uuid; proprietor uuid; guest uuid; zone_name text; due date; snap jsonb; job jsonb; items jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT id,owner_id INTO STRICT cid,proprietor FROM public.clubs;
 SELECT actor INTO STRICT guest FROM public.assistant_links WHERE club_id=cid AND chat=92;
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 8 AND 18
 AND (statement_timestamp() AT TIME ZONE name)::date-1<>current_date LIMIT 1;
 due:=(statement_timestamp() AT TIME ZONE zone_name)::date-1;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(cid,zone_name)
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(cid,proprietor,111,104,now()-interval '1 hour');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',proprietor)::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_daily_schedule(cid,true);
 snap:=public.assistant_owner_support(cid,due);
 RESET ROLE;
 items:=snap#>'{flightReview,items}';
 IF jsonb_array_length(items) IS DISTINCT FROM 2 OR snap#>'{registrations,created}' IS DISTINCT FROM '[]'::jsonb
 OR (SELECT count(DISTINCT r.id) FROM jsonb_array_elements(items) i
   JOIN public.tournament_registrations r ON r.id=(i->>'registration')::uuid AND r.club_id=cid AND r.status='pending'
   JOIN public.assistant_links l ON l.actor=r.player_id AND l.club_id=cid AND l.chat IN (92,93)
   JOIN public.multi_day_flight_ends_v1 f ON f.flight_tournament_id=r.tournament_id AND f.club_id=cid
   WHERE i=jsonb_build_object('registration',r.id,'tour',r.tournament_id,'bot',true,'endedAt',f.ended_at,
     'reference',upper(r.reference_code)) AND i->>'reference' IS NOT NULL)<>2
 THEN RAISE EXCEPTION 'pending at capture must differ from daily orders'; END IF;
 IF EXISTS(SELECT FROM public.assistant_owner_support_days WHERE business_day=current_date AND report ? 'flightReview')
 THEN RAISE EXCEPTION 'historical report rewritten'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',guest)::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.assistant_owner_support(cid,due);
   RAISE EXCEPTION 'guest read owner report';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(cid,222,104,true,1001) THEN RAISE EXCEPTION 'owner subscription'; END IF;
 job:=public.assistant_owner_claim(cid,222);
 IF job->'flightReview' IS DISTINCT FROM '{"pending":2,"bot":2}'::jsonb
 OR job->>'day' IS DISTINCT FROM due::text OR job->>'orders' IS DISTINCT FROM '0'
 OR job::text LIKE '%'||(items->0->>'reference')||'%' OR public.assistant_owner_claim(cid,222) IS NOT NULL
 THEN RAISE EXCEPTION 'owner claim totals or replay'; END IF;
 RESET ROLE;
 IF has_function_privilege('service_role','public.assistant_claim_before_flight_review(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim permissions'; END IF;
END $$;
SELECT 'PASS owner snapshot, two outstanding flight orders outside daily cohort, private claim, replay and guest denial';
ROLLBACK;
