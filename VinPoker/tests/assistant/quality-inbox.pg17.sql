-- Verify each synthetic offer and its exact consent source across the two bot bindings.
DO $$
DECLARE n int; a uuid; k text; i int; lang text; inbox jsonb; ticket uuid;
BEGIN
 FOR n IN 1..2 LOOP
   a:=('92000000-0000-4000-8000-00000000000'||n)::uuid;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',CASE WHEN current_database()='vinpoker_ops_ai_archive' AND n=2
     THEN '91000000-0000-4000-8000-000000000003' ELSE '91000000-0000-4000-8000-000000000001' END,true);
   inbox:=public.assistant_inbox(a);
   RESET ROLE;
   FOR i IN 489..500 LOOP
     k:=(720+n)::text||':'||i;
     lang:=(ARRAY['vi','vi','vi','vi','vi','vi','en','en','zh-CN','ja','ko','th'])[i-488];
     IF NOT EXISTS(SELECT FROM public.assistant_replies r WHERE r.event_key=k AND r.club_id=a
       AND r.chat_id=9000+i AND r.locale=lang AND r.state='accepted' AND r.needs_staff AND r.sources='[]')
     THEN RAISE EXCEPTION 'T% offer missing in club %',i,n; END IF;
     IF NOT EXISTS(SELECT FROM public.assistant_replies r WHERE r.event_key=(720+n)::text||':'||(i+1000)
       AND r.offer_key=k AND r.club_id=a AND r.chat_id=9000+i AND r.locale=lang AND r.state='accepted'
       AND r.support_outcome=CASE WHEN n=1 THEN 'waiting' ELSE 'declined' END)
     THEN RAISE EXCEPTION 'T% wrong decision in club %',i,n; END IF;
     IF n=1 THEN
       SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE club_id=a AND bot_id=721
         AND chat_id=9000+i AND offer_key=k AND decision_key='721:'||(i+1000) AND state='waiting';
       IF NOT EXISTS(SELECT FROM jsonb_array_elements(inbox) item WHERE item->>'id'=ticket::text
           AND item->>'locale'=lang AND item->>'state'='waiting')
         OR EXISTS(SELECT FROM public.assistant_case_inbound WHERE case_id=ticket)
       THEN RAISE EXCEPTION 'T% incorrect inbox or attached prior text',i; END IF;
     END IF;
   END LOOP;
 END LOOP;
 IF (SELECT count(*) FROM public.assistant_support_cases WHERE bot_id IN (721,722))<>12
 OR EXISTS(SELECT FROM public.assistant_support_cases c JOIN jsonb_array_elements(inbox) item
     ON item->>'id'=c.id::text WHERE c.bot_id IN (721,722))
 THEN RAISE EXCEPTION 'duplicate or declined case, or wrong club inbox'; END IF;
END $$;
SELECT 'PASS T489-T500 12 consented handoffs, 12 refusals, exact sources, no earlier messages or foreign cases';

\i tests/assistant/revision-boundary.pg17.sql

-- Only the separately granted cashier acts on the consented cases.
DO $$
DECLARE c record; req uuid; assignment text;
BEGIN
 FOR c IN SELECT id,club_id,chat_id-9000 AS probe FROM public.assistant_support_cases WHERE bot_id=721 LOOP
   req:=gen_random_uuid();
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
   PERFORM public.assistant_case_action(c.club_id,c.id,'take','0');
   SELECT item->>'actionRevision' INTO STRICT assignment FROM jsonb_array_elements(public.assistant_inbox(c.club_id)) item
     WHERE item->>'id'=c.id::text AND item->>'mine'='true';
   IF public.assistant_staff_send(c.club_id,c.id,req,'Desk T'||c.probe,'0') IS DISTINCT FROM 'stale'
   THEN RAISE EXCEPTION 'stale assignment accepted'; END IF;
   FOR attempt IN 1..2 LOOP
     IF public.assistant_staff_send(c.club_id,c.id,req,'Desk T'||c.probe,assignment) IS DISTINCT FROM 'queued'
     THEN RAISE EXCEPTION 'staff enqueue T%',c.probe; END IF;
   END LOOP;
   RESET ROLE;
 END LOOP;
END $$;

-- Roll back this probe so the same twelve queued messages remain available for HTTP delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; agent uuid:='91000000-0000-4000-8000-000000000002';
 job jsonb; k uuid; token uuid; chat bigint; grantor uuid;
BEGIN
 SET LOCAL ROLE service_role;
 job:=public.assistant_claim_staff_reply(a,721);
 k:=(job->>'key')::uuid; token:=(job->>'attempt')::uuid; chat:=(job->>'chatId')::bigint;
 IF public.assistant_authorize_staff_reply(a,721,chat,k,token) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'missing active staff delivery'; END IF;
 RESET ROLE;
 DELETE FROM public.assistant_agents WHERE club_id=a AND user_id=agent RETURNING granted_by INTO STRICT grantor;
 IF public.assistant_authorize_staff_reply(a,721,chat,k,token) THEN RAISE EXCEPTION 'removed staff'; END IF;
 INSERT INTO public.assistant_agents(club_id,user_id,granted_by) VALUES(a,agent,grantor);
 IF public.assistant_authorize_staff_reply(a,721,chat,k,token) THEN RAISE EXCEPTION 'restored old staff attempt'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS staff revocation and regrant after claim do not authorize an old reply';

\i tests/assistant/reply-recovery.pg17.sql
