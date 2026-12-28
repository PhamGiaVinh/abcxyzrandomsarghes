\i supabase/migrations/20270129000090_assistant_case_followups.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/migrations/20270129000013_assistant_owner_support.sql
\i supabase/migrations/20270129000014_assistant_activity.sql
\i supabase/migrations/20270129000091_assistant_followup_digest.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000003'; agent uuid:='91000000-0000-4000-8000-000000000002';
 old_id uuid; new_id uuid; link uuid; v jsonb; stamp timestamptz;
BEGIN
 SELECT id INTO STRICT link FROM public.assistant_links WHERE actor=u AND club_id=a;
 SELECT id INTO STRICT old_id FROM public.assistant_support_cases WHERE decision_key='422:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,old_id,'close');
 RESET ROLE;
 SELECT closed_at INTO STRICT stamp FROM public.assistant_support_cases WHERE id=old_id;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_queue_reply(a,'422:101',82,'vi','[]',true);
 v:=public.assistant_claim_reply(a,422);
 PERFORM public.assistant_finish_reply(a,'422:101',(v->>'attempt')::uuid,101);
 PERFORM public.assistant_support_decision(a,'422:102',82,102,101,'vi',true);
 RESET ROLE;
 SELECT id INTO STRICT new_id FROM public.assistant_support_cases WHERE decision_key='422:102';
 SET LOCAL ROLE authenticated;
 IF public.assistant_case_followup(a,link,new_id,old_id) IS NOT NULL THEN RAISE EXCEPTION 'T437 agent'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_case_followup(gen_random_uuid(),link,new_id,old_id) IS NOT NULL THEN RAISE EXCEPTION 'T438 club'; END IF;
 IF public.assistant_case_followup(a,link,new_id,gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'T439 stale'; END IF;
 IF public.assistant_case_followup(a,link,new_id)->>'linked' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'T440 implicit'; END IF;
 v:=public.assistant_case_followup(a,link,new_id,old_id);
 IF v->>'linked' IS DISTINCT FROM 'true' OR public.assistant_case_followup(a,link,new_id,old_id) IS DISTINCT FROM v
 THEN RAISE EXCEPTION 'T441 replay'; END IF;
 IF public.assistant_my_sharing(a,link)->>'shared' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'T442 consent'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=old_id AND state='closed' AND closed_at=stamp)
 OR (SELECT count(*) FROM public.assistant_case_followups)<>1 THEN RAISE EXCEPTION 'T443 history'; END IF;
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
 SET LOCAL ROLE authenticated;
 IF public.assistant_case_followup(a,link,new_id) IS NOT NULL THEN RAISE EXCEPTION 'T444 unlink'; END IF;
 RESET ROLE;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 UPDATE public.assistant_case_followups SET recorded_at=((current_date-5)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_support(a,current_date-5)->'followups' IS DISTINCT FROM jsonb_build_object(new_id::text,old_id)
 OR public.assistant_owner_support(a,current_date-6)->'followups' IS DISTINCT FROM '{}'::jsonb
 THEN RAISE EXCEPTION 'T445 confirmation cutoff'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS T437-T444 explicit followup, consent and closure preservation';
