-- Drain old internal bot workers before enabling recovery. One attempt per club/day.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_owner_claim_before_recovery;
REVOKE ALL ON FUNCTION public.assistant_owner_claim_before_recovery(uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 WITH lost AS (
   SELECT attempt FROM public.assistant_owner_deliveries
   WHERE club_id=p_club AND bot=p_bot AND state='sending'
     AND message_id IS NULL AND finished_at IS NULL
     AND claimed_at<statement_timestamp()-interval '5 minutes'
   ORDER BY business_day,revision LIMIT 100 FOR UPDATE SKIP LOCKED
 )
 UPDATE public.assistant_owner_deliveries d SET state='unknown',finished_at=clock_timestamp()
 FROM lost WHERE d.attempt=lost.attempt;
 RETURN public.assistant_owner_claim_before_recovery(p_club,p_bot);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
