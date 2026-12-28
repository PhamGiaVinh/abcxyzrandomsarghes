\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; link uuid;
BEGIN
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a AND chat=82;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_marketing_choice(a,link,0,true); RAISE EXCEPTION 'foreign actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
 IF public.assistant_marketing_choice(a,link,NULL,NULL) IS DISTINCT FROM '{"revision":0,"enabled":false}'::jsonb
 THEN RAISE EXCEPTION 'T431 support consent must not opt in'; END IF;
 PERFORM public.assistant_marketing_choice(a,link,0,true);
 RESET ROLE;
 IF NOT public.assistant_marketing_allowed(a,link,1) THEN RAISE EXCEPTION 'T432 opt in'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_marketing_choice(a,link,1,false);
 RESET ROLE;
 IF public.assistant_marketing_allowed(a,link,1) THEN RAISE EXCEPTION 'T433 withdrawn'; END IF;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM public.assistant_marketing_choice(a,link,0,true); RAISE EXCEPTION 'T434 stale';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 PERFORM public.assistant_marketing_choice(a,link,2,true);
 RESET ROLE;
 IF public.assistant_marketing_allowed(a,link,1) OR NOT public.assistant_marketing_allowed(a,link,3)
 THEN RAISE EXCEPTION 'T435 prior campaign revived'; END IF;
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
 IF public.assistant_marketing_allowed(a,link,3) THEN RAISE EXCEPTION 'T436 unlink'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS T431-T436 independent consent, withdrawal, stale decision, reconsent and unlink';
