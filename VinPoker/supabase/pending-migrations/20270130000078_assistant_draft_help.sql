-- Preserve existing help tickets and all consent checks.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_request_journey_help(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text)'::regprocedure)
     IS DISTINCT FROM '47d7f5b50c2a1b3758bcd16d1af551026a1f5ddfa4c0dafbf61b85b10d57e9c0'
 THEN RAISE EXCEPTION 'journey intake drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_request_journey_help(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid,
 p_offer bigint,p_update bigint,p_message bigint,p_sent bigint,p_locale text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE requested text:=p_bot||':'||p_offer; accepted text:=p_bot||':'||p_update;
 ticket_id uuid; current_binding uuid; details jsonb; joint jsonb; items text; prior public.assistant_journey_help;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-900 AND extract(epoch FROM statement_timestamp())+5
 OR p_message IS NULL OR p_message<1 OR p_offer IS NULL OR p_offer<0 OR p_update IS NULL OR p_update<0
 OR p_offer=p_update OR p_locale IS NULL OR p_locale NOT IN ('vi','en','zh-CN','ja','ko','th') THEN RETURN false; END IF;
 SELECT j.result,b.result,j.binding INTO details,joint,current_binding FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id
 LEFT JOIN public.assistant_bundles b ON b.journey=j.id
 WHERE j.id=p_journey AND l.club_id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.revoked_at IS NULL AND l.confirmed_at<=to_timestamp(p_sent) FOR SHARE OF l,c;
 IF NOT FOUND OR coalesce(joint->>'status',details->>'status','') NOT IN ('NEEDS_REVIEW','PARTIALLY_CONFIRMED','DRAFT')
 THEN RETURN false; END IF;
 SELECT string_agg((o->>'kind')||' '||(o->>'id'),', ' ORDER BY o->>'id') INTO items
 FROM jsonb_array_elements(details->'orders') o WHERE o->>'status'='NEEDS_REVIEW';
 IF joint#>>'{registration,status}'='NEEDS_REVIEW' THEN items:=concat_ws(', ',items,'registration'); END IF;
 IF joint#>>'{food,status}'='NEEDS_REVIEW' THEN items:=concat_ws(', ',items,'F&B'); END IF;
 IF items IS NULL THEN RETURN false; END IF;
 -- Match agent action lock order. Serialize competing requests even when there is no open ticket.
 SELECT id INTO ticket_id FROM public.assistant_support_cases WHERE club_id=p_club AND bot_id=p_bot AND chat_id=p_chat
 AND state<>'closed' FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||p_bot||':'||p_chat,0));
 SELECT * INTO prior FROM public.assistant_journey_help WHERE offer=requested OR decision=accepted;
 IF FOUND THEN RETURN prior.journey=p_journey AND prior.offer=requested; END IF;
 IF ticket_id IS NULL THEN
 SELECT id INTO ticket_id FROM public.assistant_support_cases WHERE club_id=p_club AND bot_id=p_bot AND chat_id=p_chat
 AND state<>'closed' FOR UPDATE NOWAIT;
 END IF;

 IF EXISTS(SELECT FROM public.assistant_replies WHERE event_key IN (requested,accepted))
 OR EXISTS(SELECT FROM public.assistant_case_inbound WHERE event_key IN (requested,accepted)) THEN RETURN false; END IF;
 -- Only rotate after validating the new consent and checking replay keys.
 -- The existing transition trigger suppresses queued sends. Never interrupt
 -- a send already in progress or mix two identities on a single transcript.
 IF ticket_id IS NOT NULL AND EXISTS(
   SELECT FROM public.assistant_journey_help h JOIN public.assistant_journeys j ON j.id=h.journey
   WHERE h.ticket=ticket_id AND j.binding<>current_binding
 ) THEN
   IF EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=ticket_id AND state='sending')
   THEN RETURN false; END IF;
   UPDATE public.assistant_support_cases SET state='closed',assigned_to=NULL,
     closed_at=clock_timestamp(),closed_for_relink=true WHERE id=ticket_id;
   ticket_id:=NULL;
 END IF;
 IF EXISTS(SELECT FROM public.assistant_journey_help WHERE journey=p_journey AND ticket=ticket_id) THEN RETURN true; END IF;
 IF ticket_id IS NULL THEN
 -- A private callback on the bot's own message proves the consent prompt was delivered.
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES(requested,p_club,p_chat,p_locale,'[]',true,'accepted',to_timestamp(p_sent),to_timestamp(p_sent),p_message);
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,support_outcome,offer_key)
 VALUES(accepted,p_club,p_chat,p_locale,'[]',false,'waiting',requested);
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key)
 VALUES(p_club,p_bot,p_chat,requested,accepted) RETURNING id INTO ticket_id;
 END IF;
 INSERT INTO public.assistant_case_inbound(event_key,case_id) VALUES(accepted,ticket_id);
 INSERT INTO public.assistant_case_content(event_key,body)
 VALUES(accepted,'Hành trình '||p_journey||' · Cần kiểm tra: '||items);
 INSERT INTO public.assistant_journey_help(journey,ticket,offer,decision) VALUES(p_journey,ticket_id,requested,accepted);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_request_journey_help(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_request_journey_help(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text)
 TO service_role;
COMMIT;
