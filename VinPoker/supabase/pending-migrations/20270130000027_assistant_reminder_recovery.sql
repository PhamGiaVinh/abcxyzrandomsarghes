-- Close lost worker attempts during the next poll. Never return them to the queue.
BEGIN;
CREATE INDEX assistant_reminders_inflight ON public.assistant_reminders(claimed_at,binding)
 WHERE state IN ('claimed','sending');
ALTER FUNCTION public.assistant_reminder_claim(uuid,bigint) RENAME TO assistant_reminder_claim_before_recovery;
REVOKE ALL ON FUNCTION public.assistant_reminder_claim_before_recovery(uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_reminder_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Match the original one-minute authorization window. A send without a receipt
 -- might already have reached Telegram. Skip workers currently writing receipts.
 WITH expired AS (
   SELECT m.binding,m.command FROM public.assistant_reminders m
   JOIN public.assistant_links l ON l.id=m.binding
   WHERE l.club_id=p_club AND l.bot=p_bot AND m.state IN ('claimed','sending')
     AND m.claimed_at<statement_timestamp()-interval '1 minute'
     AND (m.state='claimed' OR m.authorized_at<statement_timestamp()-interval '5 minutes')
   ORDER BY m.claimed_at,m.binding,m.command LIMIT 100 FOR UPDATE OF m SKIP LOCKED
 )
 UPDATE public.assistant_reminders m
 SET state=CASE WHEN m.state='sending' THEN 'unknown' ELSE 'suppressed' END,
     finished_at=clock_timestamp()
 FROM expired e WHERE e.binding=m.binding AND e.command=m.command;
 RETURN public.assistant_reminder_claim_before_recovery(p_club,p_bot);
END $$;
REVOKE ALL ON FUNCTION public.assistant_reminder_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reminder_claim(uuid,bigint) TO service_role;
COMMIT;
