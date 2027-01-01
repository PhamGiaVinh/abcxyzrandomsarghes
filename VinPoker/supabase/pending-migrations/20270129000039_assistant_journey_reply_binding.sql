-- Rollback: disable staff dispatch before restoring the prior function body
-- from 20270129000010. Keep dispatch disabled for tickets with private journeys.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_claim_staff_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.assistant_support_cases; job public.assistant_staff_outbox;
 message text; token uuid:=gen_random_uuid();
BEGIN
 SELECT c.* INTO ticket FROM public.assistant_support_cases c
 JOIN public.assistant_staff_outbox o ON o.case_id=c.id
 WHERE c.club_id=p_club AND c.bot_id=p_bot AND c.state='assigned' AND o.state='queued'
 AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox x WHERE x.case_id=c.id AND x.state='sending')
 ORDER BY o.queued_at,o.request_id LIMIT 1 FOR UPDATE OF c SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO job FROM public.assistant_staff_outbox WHERE case_id=ticket.id AND state='queued'
 ORDER BY queued_at,request_id LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=ticket.id AND state='sending')
 THEN RETURN NULL; END IF;
 SELECT body INTO message FROM public.assistant_staff_content WHERE request_id=job.request_id;
 -- A case may contain several journeys. Require every original binding,
 -- even if the same player has since linked again. Lock through claim.
 IF EXISTS(
   SELECT FROM public.assistant_journey_help h
   JOIN public.assistant_journeys j ON j.id=h.journey
   WHERE h.ticket=ticket.id AND NOT EXISTS(
     SELECT FROM public.assistant_links l WHERE l.id=j.binding
     AND l.club_id=p_club AND l.bot=p_bot AND l.chat=ticket.chat_id
     AND l.revoked_at IS NULL FOR SHARE OF l
   )
 ) OR message IS NULL OR ticket.assigned_to IS DISTINCT FROM job.actor OR NOT EXISTS(
    SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='approved' AND
    (c.owner_id=job.actor OR EXISTS(SELECT FROM public.assistant_agents a
      JOIN public.club_cashiers cc USING(club_id,user_id)
      WHERE a.club_id=c.id AND a.user_id=job.actor AND a.granted_by=c.owner_id AND a.granted_at<=job.queued_at)))
 THEN
   UPDATE public.assistant_staff_outbox SET state='suppressed',finished_at=clock_timestamp()
   WHERE request_id=job.request_id;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 UPDATE public.assistant_staff_outbox SET state='sending',claimed_at=clock_timestamp(),attempt=token
 WHERE request_id=job.request_id;
 RETURN jsonb_build_object('state','sending','key',job.request_id,'chatId',ticket.chat_id,
   'text',message,'attempt',token,'botId',p_bot);
END $$;
COMMIT;
