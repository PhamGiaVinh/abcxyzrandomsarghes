-- Simulate a worker disappearing before and after authorization.
BEGIN;
DO $$
DECLARE a uuid; ref text; sec bigint:=floor(extract(epoch FROM statement_timestamp()));
 token uuid; live uuid; rid uuid; closed timestamptz;
BEGIN
 SELECT club_id,upper(reference_code) INTO STRICT a,ref FROM public.tournament_registrations;
 PERFORM public.assistant_reminder_set(a,111,81,10,sec,ref,'vi',true);
 token:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 IF token IS NULL THEN RAISE EXCEPTION 'missing orphan claim'; END IF;
 UPDATE public.assistant_reminders SET claimed_at=now()-interval '2 minutes' WHERE attempt=token RETURNING receipt_id INTO rid;
 PERFORM public.assistant_reminder_claim(a,222);
 PERFORM public.assistant_reminder_claim(gen_random_uuid(),111);
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE attempt=token AND state='claimed')
 THEN RAISE EXCEPTION 'cross scope cleanup'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'orphan replay'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE receipt_id=rid AND attempt=token
   AND state='suppressed' AND finished_at IS NOT NULL AND authorized_at IS NULL)
 THEN RAISE EXCEPTION 'orphan claim not closed'; END IF;
 IF public.assistant_reminder_authorize(a,111,token) IS NOT NULL THEN RAISE EXCEPTION 'late authorization'; END IF;
 PERFORM public.assistant_reminder_set(a,111,81,11,sec,ref,'vi',true);
 live:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 PERFORM public.assistant_reminder_claim(a,111);
 IF public.assistant_reminder_authorize(a,111,live) IS NULL THEN RAISE EXCEPTION 'active claim lost'; END IF;
 PERFORM public.assistant_reminder_claim(a,111);
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE attempt=live AND state='sending')
 THEN RAISE EXCEPTION 'active send lost'; END IF;
 UPDATE public.assistant_reminders SET claimed_at=now()-interval '7 minutes',
   authorized_at=now()-interval '6 minutes' WHERE attempt=live RETURNING receipt_id INTO rid;
 IF public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous replay'; END IF;
 SELECT finished_at INTO STRICT closed FROM public.assistant_reminders
 WHERE receipt_id=rid AND attempt=live AND state='unknown' AND message_id IS NULL;
 IF closed IS NULL OR public.assistant_reminder_finish(a,111,live,'accepted',123)
 OR public.assistant_reminder_set(a,111,81,12,sec,ref,'vi',true) IS NOT NULL
 OR public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous receipt overwritten'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE receipt_id=rid AND finished_at=closed AND state='unknown')
 THEN RAISE EXCEPTION 'unknown outcome drift'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS orphan scope, active claims, unknown send, late receipt and replay';
