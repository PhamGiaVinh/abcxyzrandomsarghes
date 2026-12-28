\i tests/assistant/handoff.pg17.sql
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000012_assistant_customer.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000003';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 tour uuid:='93000000-0000-4000-8000-000000000001';
 ticket uuid; binding uuid; summary jsonb;
BEGIN
 INSERT INTO auth.users(id) VALUES(u);
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE decision_key='422:2';
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,u,422,82,now()-interval '1 hour') RETURNING id INTO binding;
 INSERT INTO public.tournament_registrations(club_id,player_id,tournament_id,buy_in,reference_code,status,source_entry_id)
 VALUES(a,u,tour,100,'a','confirmed',gen_random_uuid()),(a,agent,tour,100,'other','pending',NULL),
 (a,u,tour,100,'c','cancelled',NULL),(b,u,tour,100,'wrong','cancelled',NULL);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,ticket,'take');
 IF public.assistant_customer(a,ticket) IS NOT NULL THEN RAISE EXCEPTION 'no consent'; END IF;
 IF public.assistant_share_customer(a,binding,ticket,true) THEN RAISE EXCEPTION 'foreign consent'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_share_customer(a,binding,gen_random_uuid(),true)
 OR public.assistant_my_sharing(a,binding)->>'shared' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'stale ticket'; END IF;
 IF NOT public.assistant_share_customer(a,binding,ticket,true) THEN RAISE EXCEPTION 'consent'; END IF;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 summary:=public.assistant_customer(a,ticket);
 IF summary IS DISTINCT FROM '{"registrations":2,"reentries":1,"confirmed":1,"cases":1,"open":1}'::jsonb THEN RAISE EXCEPTION 'counts'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_customer(a,ticket) IS NOT NULL OR public.assistant_customer(b,ticket) IS NOT NULL THEN RAISE EXCEPTION 'wrong reader'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_share_customer(a,binding,ticket,false);
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.assistant_customer(a,ticket) IS NOT NULL THEN RAISE EXCEPTION 'revoked'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_customer_events)<>3 THEN RAISE EXCEPTION 'audit'; END IF;
END $$;
SELECT 'PASS scoped customer counts, reader assignment, withdrawal and audit';
\i tests/assistant/marketing-choice.pg17.sql
\i tests/assistant/followup.pg17.sql
