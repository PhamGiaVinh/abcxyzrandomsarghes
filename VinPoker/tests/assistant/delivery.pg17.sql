\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; job jsonb; binding uuid;
BEGIN
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,u,111,81,clock_timestamp()) RETURNING id INTO binding;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_daily_schedule(a,true);
 IF has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim exposed'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_subscribe(a,111,81,true,1) OR public.assistant_owner_subscribe(a,222,82,true,2)
 OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'bad scope'; END IF;
 IF NOT public.assistant_owner_subscribe(a,222,81,true,3) THEN RAISE EXCEPTION 'subscribe'; END IF;
 IF public.assistant_owner_claim(a,333) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 PERFORM public.assistant_owner_subscribe(a,222,81,false,4);
 IF public.assistant_owner_claim(a,222) IS NOT NULL OR public.assistant_owner_subscribe(a,222,81,true,3) THEN RAISE EXCEPTION 'unsubscribe'; END IF;
 PERFORM public.assistant_owner_subscribe(a,222,81,true,5);
 job:=public.assistant_owner_claim(a,222);
 IF job->>'chat' IS DISTINCT FROM '81' OR job->>'attempt' IS NULL OR job::text LIKE '%sources%'
 OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'claim'; END IF;
 IF public.assistant_owner_finish(a,333,(job->>'attempt')::uuid,99)
 OR NOT public.assistant_owner_finish(a,222,(job->>'attempt')::uuid,NULL)
 OR public.assistant_owner_finish(a,222,(job->>'attempt')::uuid,99)
 OR public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous retry'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_unlink(a,binding);
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_subscribe(a,222,81,true,6) THEN RAISE EXCEPTION 'revoked'; END IF;
END $$;
SELECT 'PASS private owner subscription, dedicated bot, single claim and ambiguous delivery';
