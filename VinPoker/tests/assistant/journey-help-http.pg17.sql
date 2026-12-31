\i tests/assistant/journey-help.pg17.sql
\i supabase/pending-migrations/20270129000026_assistant_journey_status.sql
-- Install journey confirmation scope here.
\i supabase/pending-migrations/20270129000081_assistant_split_room_guard.sql
\i supabase/pending-migrations/20270130000077_assistant_sold_out.sql
\i supabase/pending-migrations/20270130000078_assistant_draft_help.sql
RESET ROLE;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; j uuid;
BEGIN
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,'91000000-0000-4000-8000-000000000001',112,81,now()-interval '1 minute');
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,gen_random_uuid(),'room','Twin',current_date+2,1,500),
 (a,gen_random_uuid(),'ride','Airport',now()+interval '1 day',1,80);
 SELECT (public.assistant_journey_quote(a,112,81,99,floor(extract(epoch from now()))::bigint,array_agg(id))->>'id')::uuid
 INTO j FROM public.assistant_inventory WHERE club_id=a;
 UPDATE public.assistant_inventory SET capacity=0 WHERE club_id=a AND kind='ride';
 IF public.assistant_journey_confirm(a,112,81,j)->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED'
 THEN RAISE EXCEPTION 'missing partial'; END IF;
END $$;
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
-- The original ticket is assigned, but bot 111's customer has unlinked.
-- Reusing the same Telegram address must not revive the old journey.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid; r uuid:=gen_random_uuid();
BEGIN
 SELECT id INTO STRICT t FROM public.assistant_support_cases WHERE decision_key='111:302';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 PERFORM public.assistant_staff_send(a,t,r,'Old journey reply');
 RESET ROLE;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,'91000000-0000-4000-8000-000000000002',111,81,now());
 SET LOCAL ROLE service_role;
 IF public.assistant_claim_staff_reply(a,111) IS DISTINCT FROM '{"state":"suppressed"}'::jsonb
 OR public.assistant_claim_staff_reply(a,111) IS NOT NULL THEN RAISE EXCEPTION 'stale journey reply'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=r AND state='suppressed' AND finished_at IS NOT NULL)
 THEN RAISE EXCEPTION 'missing suppression evidence'; END IF;
END $$;
-- A fresh request on the same Telegram address must not share the old transcript.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; old_id uuid; new_id uuid; j uuid;
 sent bigint:=ceil(extract(epoch FROM statement_timestamp())); r uuid:=gen_random_uuid();
BEGIN
 SELECT id INTO STRICT old_id FROM public.assistant_support_cases WHERE decision_key='111:302';
 UPDATE public.assistant_inventory SET capacity=1 WHERE club_id=a AND kind='ride';
 SELECT (public.assistant_journey_quote(a,111,81,101,sent,array_agg(id))->>'id')::uuid
 INTO j FROM public.assistant_inventory WHERE club_id=a AND kind='ride';
 UPDATE public.assistant_inventory SET capacity=0 WHERE club_id=a AND kind='ride';
 IF public.assistant_journey_confirm(a,111,81,j)->>'status' IS DISTINCT FROM 'DRAFT'
 THEN RAISE EXCEPTION 'expected draft'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_request_journey_help(a,111,81,j,301,404,101,sent,'vi')
 THEN RAISE EXCEPTION 'old consent accepted'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=old_id AND state='assigned')
 THEN RAISE EXCEPTION 'replay closed original ticket'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_request_journey_help(a,111,81,j,401,402,101,sent,'vi')
 OR NOT public.assistant_request_journey_help(a,111,81,j,401,403,101,sent,'vi')
 THEN RAISE EXCEPTION 'new consent'; END IF;
 RESET ROLE;
 SELECT ticket INTO STRICT new_id FROM public.assistant_journey_help WHERE journey=j;
 IF old_id=new_id OR NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=old_id AND closed_for_relink AND state='closed')
 OR (SELECT count(*) FROM public.assistant_case_inbound WHERE case_id=old_id)<>2
 OR (SELECT count(*) FROM public.assistant_case_inbound WHERE case_id=new_id)<>1
 THEN RAISE EXCEPTION 'mixed journey transcripts'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 PERFORM public.assistant_case_action(a,new_id,'take');
 PERFORM public.assistant_staff_send(a,new_id,r,'New journey reply');
 SET LOCAL ROLE service_role;
 IF public.assistant_claim_staff_reply(a,111)->>'key' IS DISTINCT FROM r::text
 THEN RAISE EXCEPTION 'new reply suppressed'; END IF;
END $$;
SELECT 'PASS separate relinked journey transcripts, consent replay, new staff claim';

\i supabase/pending-migrations/20270129000045_assistant_arrivals.sql
\i supabase/pending-migrations/20270129000049_assistant_service_cancellations.sql
\i supabase/pending-migrations/20270129000052_assistant_keep_journey.sql
\i supabase/pending-migrations/20270129000054_assistant_keep_preview.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; j uuid; ts bigint:=floor(extract(epoch FROM now()));
BEGIN
 SELECT id INTO STRICT j FROM public.assistant_journeys WHERE request_id=99;
 IF has_function_privilege('authenticated','public.assistant_keep_journey(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text)','EXECUTE')
 OR has_table_privilege('service_role','public.assistant_journey_keeps','INSERT')
 THEN RAISE EXCEPTION 'keep permissions'; END IF;
 INSERT INTO public.assistant_service_cancellations(order_id,journey) VALUES(gen_random_uuid(),j);
 IF public.assistant_keep_journey(a,112,81,j,11,12,13,ts,'vi') THEN RAISE EXCEPTION 'pending cancellation'; END IF;
 UPDATE public.assistant_service_cancellations SET state='DECLINED',decided_by=gen_random_uuid(),decided_at=now() WHERE journey=j;
 SET LOCAL ROLE service_role;
 IF public.assistant_keep_preview(a,112,81,j,ts) IS DISTINCT FROM 'available'
 OR public.assistant_keep_preview(a,112,82,j,ts) IS NOT NULL
 OR public.assistant_keep_preview(a,111,81,j,ts) IS NOT NULL
 OR public.assistant_keep_preview(gen_random_uuid(),112,81,j,ts) IS NOT NULL
 OR public.assistant_keep_preview(a,112,81,j,ts-400) IS NOT NULL
 OR has_function_privilege('authenticated','public.assistant_keep_preview(uuid,bigint,bigint,uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'preview scope'; END IF;
 IF public.assistant_keep_journey(gen_random_uuid(),112,81,j,11,12,13,ts,'vi')
 OR public.assistant_keep_journey(a,112,82,j,11,12,13,ts,'vi')
 OR public.assistant_keep_journey(a,112,81,j,11,12,13,ts-400,'vi')
 THEN RAISE EXCEPTION 'keep binding or expiry'; END IF;
END $$;
