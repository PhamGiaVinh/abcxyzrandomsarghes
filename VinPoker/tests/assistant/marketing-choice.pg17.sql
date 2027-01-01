\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
BEGIN;
\i tests/assistant/support-checks.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; link uuid;
BEGIN
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a AND chat=82;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_marketing_choice(a,link,0,true); RAISE EXCEPTION 'foreign actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
 PERFORM pg_temp.support_check(431,'support only',public.assistant_marketing_choice(a,link,NULL,NULL),
   '{"revision":0,"enabled":false}');
 PERFORM public.assistant_marketing_choice(a,link,0,true);
 RESET ROLE;
 PERFORM pg_temp.support_check(432,'allowed at consent revision 1',to_jsonb(public.assistant_marketing_allowed(a,link,1)),'true');
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_marketing_choice(a,link,1,false);
 RESET ROLE;
 PERFORM pg_temp.support_check(433,'allowed after withdrawal',to_jsonb(public.assistant_marketing_allowed(a,link,1)),'false');
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM public.assistant_marketing_choice(a,link,0,true); RAISE EXCEPTION 'T434 stale';
 EXCEPTION WHEN serialization_failure THEN
   PERFORM pg_temp.support_check(434,'stale decision SQLSTATE',to_jsonb(SQLSTATE),'"40001"');
 END;
 PERFORM public.assistant_marketing_choice(a,link,2,true);
 RESET ROLE;
 PERFORM pg_temp.support_check(435,'eligibility after reconsent',
   jsonb_build_object('old',public.assistant_marketing_allowed(a,link,1),'current',public.assistant_marketing_allowed(a,link,3)),
   '{"old":false,"current":true}');
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
 PERFORM pg_temp.support_check(436,'allowed after unlink',to_jsonb(public.assistant_marketing_allowed(a,link,3)),'false');
END $$;
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS T431-T436 independent consent, withdrawal, stale decision, reconsent and unlink';
