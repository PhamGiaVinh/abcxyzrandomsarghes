-- Only the synthetic private-http audience. Roll back before the normal delivery tests.
BEGIN;
DO $$
DECLARE b public.assistant_private_batches; j jsonb; attempt_id uuid; ticket uuid; first_peer bigint;
BEGIN
 SELECT * INTO STRICT b FROM public.assistant_private_batches;
 SET LOCAL ROLE service_role;
 j:=public.assistant_private_claim(b.club_id,b.id,b.bot);
 first_peer:=(j->>'chat')::bigint;
 attempt_id:=(j->>'attempt')::uuid;
 IF first_peer IS DISTINCT FROM 81 OR attempt_id IS NULL THEN RAISE EXCEPTION 'campaign setup'; END IF;
 RESET ROLE;
 FOR i IN 81..82 LOOP
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,finished_at)
   VALUES('411:'||i,b.club_id,i,'vi','[]',true,'accepted',i,clock_timestamp());
   INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,finished_at,offer_key,support_outcome)
   VALUES('411:'||(100+i),b.club_id,i,'vi','[]',false,'accepted',100+i,clock_timestamp(),'411:'||i,'waiting');
   INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key)
   VALUES(b.club_id,b.bot,i,'411:'||i,'411:'||(100+i)) RETURNING id INTO ticket;
   IF i=81 THEN
     UPDATE public.assistant_support_cases SET state='assigned',assigned_to=b.owner_id WHERE id=ticket;
   END IF;
 END LOOP;
 SET LOCAL ROLE service_role;
 IF public.assistant_private_authorize(b.club_id,b.bot,attempt_id,81,j->>'body') IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'campaign allowed during staff takeover'; END IF;
 IF public.assistant_private_finish(b.club_id,attempt_id,'accepted',55) THEN RAISE EXCEPTION 'accepted suppressed send'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_private_recipients WHERE attempt=attempt_id
   AND state='suppressed' AND authorized_at IS NULL AND finished_at IS NOT NULL AND message_id IS NULL)
 THEN RAISE EXCEPTION 'missing suppression evidence'; END IF;
 j:=public.assistant_private_claim(b.club_id,b.id,b.bot);
 attempt_id:=(j->>'attempt')::uuid;
 IF public.assistant_private_authorize(b.club_id,b.bot,attempt_id,82,j->>'body') IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'different peer blocked'; END IF;
 BEGIN
   UPDATE public.assistant_support_cases SET state='assigned',assigned_to=b.owner_id WHERE id=ticket;
   RAISE EXCEPTION 'staff took over during authorized campaign';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
 IF NOT public.assistant_private_finish(b.club_id,attempt_id,'unknown',NULL) THEN RAISE EXCEPTION 'missing send outcome'; END IF;
 UPDATE public.assistant_support_cases SET state='assigned',assigned_to=b.owner_id WHERE id=ticket;
 IF EXISTS(SELECT FROM public.assistant_direct_leases) THEN RAISE EXCEPTION 'outbound reservation leak'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS assigned campaign suppression, peer isolation, authorized send and unknown release';
