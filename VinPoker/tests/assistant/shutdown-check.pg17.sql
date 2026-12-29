DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF NOT EXISTS(SELECT FROM public.assistant_replies WHERE club_id=a AND event_key='12:1' AND chat_id=81
   AND state='unknown' AND attempt IS NOT NULL AND finished_at>=claimed_at AND message_id IS NULL
   AND feedback_invited IS NOT TRUE) THEN RAISE EXCEPTION 'missing drain evidence'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_commands c JOIN public.assistant_links l ON l.id=c.binding
   WHERE l.club_id=a AND l.chat=81 AND c.bot=15 AND c.message_id=2)
 OR EXISTS(SELECT FROM public.assistant_owner_channels WHERE club_id=a)
 THEN RAISE EXCEPTION 'opt-out was lost'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_claim_reply(a,12) IS NOT NULL OR public.assistant_owner_claim(a,15) IS NOT NULL
 OR public.assistant_owner_subscribe(a,15,81,true,1,12,floor(extract(epoch FROM statement_timestamp()))::bigint) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'unexpected replay'; END IF;
END $$;
