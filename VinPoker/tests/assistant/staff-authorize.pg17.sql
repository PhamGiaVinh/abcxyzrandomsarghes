\i supabase/pending-migrations/20270130000019_assistant_staff_authorize.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; k uuid; token uuid; link_id uuid; ticket_id uuid;
BEGIN
 SELECT o.request_id,o.attempt,j.binding,t.id INTO STRICT k,token,link_id,ticket_id
 FROM public.assistant_staff_outbox o JOIN public.assistant_support_cases t ON t.id=o.case_id
 JOIN public.assistant_journey_help h ON h.ticket=t.id JOIN public.assistant_journeys j ON j.id=h.journey
 WHERE t.club_id=a AND t.bot_id=111 AND t.chat_id=81 AND o.state='sending';
 IF has_function_privilege('authenticated','public.assistant_authorize_staff_reply(uuid,bigint,bigint,uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_authorize_staff_reply(uuid,bigint,bigint,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'staff delivery grants'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_authorize_staff_reply(a,111,81,k,token) IS DISTINCT FROM true
 OR public.assistant_authorize_staff_reply(a,112,81,k,token)
 OR public.assistant_authorize_staff_reply(a,111,82,k,token)
 OR public.assistant_authorize_staff_reply(gen_random_uuid(),111,81,k,token)
 OR public.assistant_authorize_staff_reply(a,111,81,k,gen_random_uuid())
 OR public.assistant_authorize_staff_reply(a,111,81,gen_random_uuid(),token)
 THEN RAISE EXCEPTION 'wrong staff scope'; END IF;
 RESET ROLE;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE id=link_id;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 SELECT club_id,actor,bot,chat,clock_timestamp() FROM public.assistant_links WHERE id=link_id;
 SET LOCAL ROLE service_role;
 IF public.assistant_authorize_staff_reply(a,111,81,k,token) THEN RAISE EXCEPTION 'stale binding'; END IF;
 PERFORM public.assistant_finish_staff_reply(a,k,token,NULL);
 IF public.assistant_claim_staff_reply(a,111) IS NOT NULL THEN RAISE EXCEPTION 'retried'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=ticket_id AND request_id=k AND state='unknown'
   AND finished_at IS NOT NULL AND message_id IS NULL) THEN RAISE EXCEPTION 'lost receipt'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS staff delivery binding revoked after claim, same chat relink, scope, receipt and no replay';
