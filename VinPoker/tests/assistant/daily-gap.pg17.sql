-- A club missed several daily runs but an owner already read one day manually.
BEGIN;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000002';
 latest date; zone_name text; prior jsonb; n int; delivery jsonb;
BEGIN
 SELECT business_day,report->>'timezone' INTO STRICT latest,zone_name FROM public.assistant_owner_support_days WHERE club_id=a;
 -- First eligible 07:00 is latest-3 + 1. The previous morning was before consent.
 INSERT INTO public.assistant_daily_optins(club_id,owner_id,enabled_at)
 VALUES(b,u,((latest-3)+time '08:00') AT TIME ZONE zone_name);
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(b,u,111,82,now()-interval '1 hour');
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_owner_subscribe(b,222,82,true,1002);
 RESET ROLE;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 prior:=public.assistant_owner_support(b,latest-2);
 RESET ROLE;
 n:=public.assistant_run_daily();
 IF n<>1 OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days WHERE club_id=b AND business_day=latest)
 THEN RAISE EXCEPTION 'latest day not prioritized'; END IF;
 SET LOCAL ROLE service_role;
 delivery:=public.assistant_owner_claim(b,222);
 IF delivery->>'day' IS DISTINCT FROM latest::text THEN RAISE EXCEPTION 'latest missing'; END IF;
 RESET ROLE;
 n:=public.assistant_run_daily();
 IF n<>1 OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days WHERE club_id=b AND business_day=latest-1)
 THEN RAISE EXCEPTION 'missing most recent gap'; END IF;
 n:=public.assistant_run_daily();
 IF n<>1 OR NOT EXISTS(SELECT FROM public.assistant_owner_support_days WHERE club_id=b AND business_day=latest-3)
 THEN RAISE EXCEPTION 'older gap behind manual report'; END IF;
 IF public.assistant_run_daily()<>0 THEN RAISE EXCEPTION 'pre-consent or duplicate'; END IF;
 IF (SELECT count(*) FROM public.assistant_owner_support_days WHERE club_id=b)<>4 OR
 (SELECT report FROM public.assistant_owner_support_days WHERE club_id=b AND business_day=latest-2) IS DISTINCT FROM prior
 THEN RAISE EXCEPTION 'manual snapshot changed'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(b,222) IS NOT NULL THEN RAISE EXCEPTION 'historical delivery'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_owner_deliveries WHERE club_id=b)<>1 THEN RAISE EXCEPTION 'duplicate delivery'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS latest first, historical gaps, manual revision preserved, no pre-consent or old delivery';
