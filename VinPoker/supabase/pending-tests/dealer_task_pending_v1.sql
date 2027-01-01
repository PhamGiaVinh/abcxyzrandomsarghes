\set ON_ERROR_STOP on
-- Synthetic integrated local fixture only. All test rows roll back.
BEGIN;
DO $test$
DECLARE c uuid; other uuid; own uuid; userset uuid[]; a uuid; b uuid;
 d uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); t uuid; r uuid:=gen_random_uuid();
 expected jsonb; events bigint;
BEGIN
 IF current_database()<>'vinpoker_ops_291' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR to_regnamespace('net') IS NOT NULL OR EXISTS(SELECT FROM public.dealers)
 OR EXISTS(SELECT FROM private.club_task_v1) THEN RAISE EXCEPTION 'isolated fixture required'; END IF;
 IF has_function_privilege('anon','public.dealer_task_pending_v1(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon'; END IF;
 SELECT id,owner_id INTO STRICT c,own FROM public.clubs WHERE id IN(SELECT club_id FROM public.club_accountants);
 SELECT id INTO STRICT other FROM public.clubs WHERE id<>c;
 SELECT array_agg(id ORDER BY id) INTO userset FROM auth.users WHERE id NOT IN(SELECT owner_id FROM public.clubs UNION SELECT user_id FROM public.club_accountants);
 a:=userset[1]; b:=userset[2];
 INSERT INTO public.dealers(id,user_id,club_id,full_name,status) VALUES(d,a,c,'Dealer A','active'),(e,b,c,'Dealer B','active');
 expected:=jsonb_build_object('actor',a,'club',c,'dealer',d,'pending',0);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF public.dealer_task_pending_v1(c,d) IS DISTINCT FROM expected THEN RAISE EXCEPTION 'empty'; END IF;
 BEGIN PERFORM public.dealer_task_pending_v1(other,d); RAISE EXCEPTION 'wrong club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.dealer_task_pending_v1(c,e); RAISE EXCEPTION 'wrong dealer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',own::text,true);
 BEGIN PERFORM public.dealer_task_pending_v1(c,d); RAISE EXCEPTION 'owner impersonation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 t:=public.club_task_create_v2(c,d,a,'dealer','Internal only',r,NULL,'normal',NULL,false,NULL,NULL);
 PERFORM public.club_task_create_v2(c,d,a,'dealer','Internal only',r,NULL,'normal',NULL,false,NULL,NULL);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF public.dealer_task_pending_v1(c,d) IS DISTINCT FROM (expected||'{"pending":1}'::jsonb) THEN RAISE EXCEPTION 'retry'; END IF;
 PERFORM public.club_task_act_v2(c,t,1,'accept',gen_random_uuid(),NULL,NULL,NULL,NULL);
 IF public.dealer_task_pending_v1(c,d) IS DISTINCT FROM expected THEN RAISE EXCEPTION 'accepted'; END IF;
 PERFORM set_config('request.jwt.claim.sub',own::text,true);
 PERFORM public.club_task_act_v2(c,t,2,'transfer',gen_random_uuid(),e,b,'dealer',NULL);
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF public.dealer_task_pending_v1(c,e) IS DISTINCT FROM jsonb_build_object('actor',b,'club',c,'dealer',e,'pending',1) THEN RAISE EXCEPTION 'transfer'; END IF;
 PERFORM set_config('request.jwt.claim.sub',own::text,true);
 PERFORM public.club_task_act_v2(c,t,3,'transfer',gen_random_uuid(),d,a,'dealer',NULL);
 RESET ROLE;
 SELECT count(*) INTO events FROM private.task_history_v1;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF public.dealer_task_pending_v1(c,e)->>'pending' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'stale member'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 FOR i IN 1..2 LOOP
  IF public.dealer_task_pending_v1(c,d) IS DISTINCT FROM (expected||'{"pending":1}'::jsonb) THEN RAISE EXCEPTION 'reassigned'; END IF;
 END LOOP;
 RESET ROLE;
 IF events<>4 OR events<>(SELECT count(*) FROM private.task_history_v1) THEN RAISE EXCEPTION 'read side effect'; END IF;
 UPDATE public.dealers SET deleted_at=now() WHERE id=d;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM public.dealer_task_pending_v1(c,d); RAISE EXCEPTION 'retired'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
END $test$;
ROLLBACK;
