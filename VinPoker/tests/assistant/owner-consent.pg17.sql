\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; ts bigint:=floor(extract(epoch FROM statement_timestamp()));
 u uuid:='91000000-0000-4000-8000-000000000001';
BEGIN
 IF has_function_privilege('service_role','public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'subscription grants'; END IF;
 UPDATE public.assistant_links SET confirmed_at=to_timestamp(ts-600) WHERE club_id=a;
 UPDATE public.assistant_daily_optins SET enabled_at=to_timestamp(ts-500) WHERE club_id=a;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_subscribe(a,117,81,true,10,111,ts-121)
 OR public.assistant_owner_subscribe(a,117,81,true,10,111,ts+6)
 OR public.assistant_owner_subscribe(a,117,81,true,10,112,ts)
 OR public.assistant_owner_subscribe(a,117,81,true,10,111,NULL)
 OR public.assistant_owner_subscribe(a,117,82,true,10,111,ts)
 OR public.assistant_owner_subscribe(a,111,81,true,10,111,ts)
 OR NOT public.assistant_owner_subscribe(a,117,81,true,10,111,ts-119)
 OR NOT public.assistant_owner_subscribe(a,117,81,false,11,111,ts-121)
 OR public.assistant_owner_subscribe(a,117,81,true,10,111,ts)
 THEN RAISE EXCEPTION 'invalid scope, timing or command order'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.assistant_owner_channels WHERE club_id=a) THEN RAISE EXCEPTION 'opt-out'; END IF;
 UPDATE public.assistant_daily_optins SET enabled_at=to_timestamp(ts-20) WHERE club_id=a;
 IF public.assistant_owner_subscribe(a,117,81,true,12,111,ts-21) THEN RAISE EXCEPTION 'predates schedule'; END IF;
 UPDATE public.assistant_links SET revoked_at=to_timestamp(ts-15) WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,u,111,81,to_timestamp(ts-10));
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_subscribe(a,117,81,true,13,111,ts-11)
 OR NOT public.assistant_owner_subscribe(a,117,81,true,14,111,ts-9)
 OR public.assistant_owner_subscribe(a,117,81,false,15,111,ts-11)
 THEN RAISE EXCEPTION 'relink command'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_channels c JOIN public.assistant_links l ON c.binding=l.id
 WHERE c.club_id=a AND l.revoked_at IS NULL AND c.bot=117) THEN RAISE EXCEPTION 'current channel'; END IF;
END $$;
ROLLBACK;
\i supabase/pending-migrations/ROLLBACK_20270130000017_assistant_owner_consent.sql
DO $$ BEGIN
 IF NOT has_function_privilege('service_role','public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint)','EXECUTE')
 OR to_regprocedure('public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint)') IS NOT NULL
 THEN RAISE EXCEPTION 'consent rollback'; END IF;
END $$;
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql
SELECT 'PASS dated owner subscription, binding change, schedule, opt-out, grants, rollback and reapply';
