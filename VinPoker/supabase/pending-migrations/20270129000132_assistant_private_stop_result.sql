-- After 126 and 131. Rollback in one transaction: drop this wrapper, restore
-- the original function name and service_role grant. Retain all stop records.
BEGIN;
ALTER FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text)
 RENAME TO assistant_private_authorize_before_stop;
REVOKE ALL ON FUNCTION public.assistant_private_authorize_before_stop(uuid,bigint,uuid,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_private_authorize(
 p_club uuid,p_bot bigint,p_attempt uuid,p_chat bigint,p_body text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE decision boolean;
BEGIN
 decision:=public.assistant_private_authorize_before_stop(p_club,p_bot,p_attempt,p_chat,p_body);
 IF decision IS NOT NULL THEN RETURN decision; END IF;

 -- A stop may have committed while the original SELECT waited for the row.
 -- Only an audited suppression can turn an ambiguous result into a denial.
 IF EXISTS (
   SELECT FROM public.assistant_private_recipients t
   JOIN public.assistant_private_batches b ON b.id=t.batch
   JOIN public.assistant_private_stops s ON s.batch=t.batch AND s.stopped_at=t.finished_at
   JOIN public.assistant_links l ON l.id=t.binding
   WHERE t.attempt=p_attempt AND t.state='suppressed' AND t.authorized_at IS NULL
   AND t.claimed_at IS NOT NULL AND b.club_id=p_club AND b.bot=p_bot
   AND l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat
 ) THEN RETURN false; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text) TO service_role;
COMMIT;
