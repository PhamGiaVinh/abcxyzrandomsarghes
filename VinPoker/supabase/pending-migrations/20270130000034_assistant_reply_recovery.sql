-- Deploy bounded reply workers first. A lost receipt never authorizes another send.
BEGIN;
CREATE INDEX assistant_reply_inflight ON public.assistant_replies
 (club_id,split_part(event_key,':',1),claimed_at,event_key) WHERE state='sending';
CREATE INDEX assistant_staff_inflight ON public.assistant_staff_outbox
 (claimed_at,case_id,request_id) WHERE state='sending';

ALTER FUNCTION public.assistant_claim_reply(uuid,bigint) RENAME TO assistant_claim_reply_before_recovery;
ALTER FUNCTION public.assistant_claim_staff_reply(uuid,bigint) RENAME TO assistant_claim_staff_reply_before_recovery;
REVOKE ALL ON FUNCTION public.assistant_claim_reply_before_recovery(uuid,bigint),
 public.assistant_claim_staff_reply_before_recovery(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_claim_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 WITH lost AS (
   SELECT event_key FROM public.assistant_replies
   WHERE club_id=p_club AND split_part(event_key,':',1)=p_bot::text AND state='sending'
     AND attempt IS NOT NULL AND message_id IS NULL AND finished_at IS NULL
     AND claimed_at<statement_timestamp()-interval '5 minutes'
   ORDER BY claimed_at,event_key LIMIT 100 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.assistant_replies r SET state='unknown',finished_at=clock_timestamp()
 FROM lost WHERE r.event_key=lost.event_key;
 RETURN public.assistant_claim_reply_before_recovery(p_club,p_bot);
END $$;

CREATE FUNCTION public.assistant_claim_staff_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 WITH lost AS (
   SELECT o.request_id FROM public.assistant_staff_outbox o
   JOIN public.assistant_support_cases c ON c.id=o.case_id
   WHERE c.club_id=p_club AND c.bot_id=p_bot AND o.state='sending'
     AND o.attempt IS NOT NULL AND o.message_id IS NULL AND o.finished_at IS NULL
     AND o.claimed_at<statement_timestamp()-interval '5 minutes'
   ORDER BY o.claimed_at,o.case_id,o.request_id LIMIT 100 FOR UPDATE OF o SKIP LOCKED
 )
 UPDATE public.assistant_staff_outbox o SET state='unknown',finished_at=clock_timestamp()
 FROM lost WHERE o.request_id=lost.request_id;
 RETURN public.assistant_claim_staff_reply_before_recovery(p_club,p_bot);
END $$;
REVOKE ALL ON FUNCTION public.assistant_claim_reply(uuid,bigint),
 public.assistant_claim_staff_reply(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_claim_reply(uuid,bigint),
 public.assistant_claim_staff_reply(uuid,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
