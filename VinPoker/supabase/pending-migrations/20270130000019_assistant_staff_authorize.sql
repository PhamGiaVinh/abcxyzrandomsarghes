-- Install after journey help. Recheck the claimed staff message immediately before delivery.
BEGIN;
CREATE FUNCTION public.assistant_authorize_staff_reply(p_club uuid,p_bot bigint,p_chat bigint,p_key uuid,p_attempt uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(
   SELECT FROM public.assistant_staff_outbox o
   JOIN public.assistant_staff_content m ON m.request_id=o.request_id
   JOIN public.assistant_support_cases t ON t.id=o.case_id
   JOIN public.clubs c ON c.id=t.club_id AND c.status='approved'
   WHERE o.request_id=p_key AND o.attempt=p_attempt AND o.state='sending'
     AND o.finished_at IS NULL AND o.message_id IS NULL AND o.claimed_at IS NOT NULL
     AND t.club_id=p_club AND t.bot_id=p_bot AND t.chat_id=p_chat AND p_chat>0
     AND t.state='assigned' AND t.assigned_to=o.actor
     AND (c.owner_id=o.actor OR EXISTS(
       SELECT FROM public.assistant_agents a JOIN public.club_cashiers cc USING(club_id,user_id)
       WHERE a.club_id=c.id AND a.user_id=o.actor AND a.granted_by=c.owner_id AND a.granted_at<=o.queued_at))
     AND NOT EXISTS(
       SELECT FROM public.assistant_journey_help h
       WHERE h.ticket=t.id AND NOT EXISTS(
         SELECT FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
         WHERE j.id=h.journey AND l.club_id=c.id AND l.bot=p_bot AND l.chat=p_chat
           AND l.confirmed_at<=o.claimed_at AND l.revoked_at IS NULL))
 );
$$;
REVOKE ALL ON FUNCTION public.assistant_authorize_staff_reply(uuid,bigint,bigint,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_authorize_staff_reply(uuid,bigint,bigint,uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
