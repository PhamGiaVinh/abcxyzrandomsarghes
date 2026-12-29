BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; job jsonb; t uuid; day0 date; rev integer;
BEGIN
 IF has_function_privilege('authenticated','public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'delivery check exposed'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(a,117,81,true,30,111,ceil(extract(epoch FROM clock_timestamp()))::bigint)
 THEN RAISE EXCEPTION 'subscribe'; END IF;
 job:=public.assistant_owner_claim(a,117);
 t:=(job->>'attempt')::uuid; day0:=(job->>'day')::date; rev:=(job->>'revision')::integer;
 IF public.assistant_owner_authorize(a,117,t,111,81,day0,rev) IS DISTINCT FROM true
 OR public.assistant_owner_authorize(a,117,t,112,81,day0,rev)
 OR public.assistant_owner_authorize(a,117,t,111,82,day0,rev)
 OR public.assistant_owner_authorize(a,117,t,111,81,day0,rev+1)
 OR public.assistant_owner_authorize(a,117,t,111,81,day0-1,rev)
 OR public.assistant_owner_authorize(a,117,gen_random_uuid(),111,81,day0,rev)
 OR public.assistant_owner_authorize(gen_random_uuid(),117,t,111,81,day0,rev)
 THEN RAISE EXCEPTION 'invalid initial scope'; END IF;
 RESET ROLE;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE club_id=a;
 IF public.assistant_owner_authorize(a,117,t,111,81,day0,rev) THEN RAISE EXCEPTION 'revocation'; END IF;
 UPDATE public.assistant_links SET revoked_at=NULL WHERE club_id=a;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 SELECT club_id,business_day,rev+1,report FROM public.assistant_owner_support_days
 WHERE club_id=a AND business_day=day0 AND revision=rev;
 IF public.assistant_owner_authorize(a,117,t,111,81,day0,rev) THEN RAISE EXCEPTION 'superseded'; END IF;
 SET LOCAL ROLE service_role;
 job:=public.assistant_owner_claim(a,117);
 t:=(job->>'attempt')::uuid; rev:=rev+1;
 IF NOT public.assistant_owner_authorize(a,117,t,111,81,day0,rev) THEN RAISE EXCEPTION 'correction'; END IF;
 PERFORM public.assistant_owner_subscribe(a,117,81,false,31,111,ceil(extract(epoch FROM clock_timestamp()))::bigint);
 IF public.assistant_owner_authorize(a,117,t,111,81,day0,rev) THEN RAISE EXCEPTION 'after opt-out'; END IF;
 IF NOT public.assistant_owner_subscribe(a,117,81,true,32,111,ceil(extract(epoch FROM clock_timestamp()))::bigint)
 OR public.assistant_owner_authorize(a,117,t,111,81,day0,rev) THEN RAISE EXCEPTION 'reused old attempt'; END IF;
 IF NOT public.assistant_owner_finish(a,117,t,NULL) OR public.assistant_owner_claim(a,117) IS NOT NULL
 THEN RAISE EXCEPTION 'replay after denial'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS Owner pre-send scope, revocation, superseded revision, opt-out, resubscribe and no replay';
