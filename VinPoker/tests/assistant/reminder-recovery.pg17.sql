-- Simulate a worker disappearing before and after authorization.
BEGIN;
DO $$
DECLARE a uuid; ref text; sec bigint:=floor(extract(epoch FROM statement_timestamp()));
 token uuid; live uuid; rid uuid; closed timestamptz; ticket uuid; agent uuid;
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
 IF EXISTS(SELECT FROM pg_proc p CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) role_name
   WHERE p.proname IN ('assistant_campaign_before_handoff','assistant_reminder_before_handoff',
     'assistant_hold_outbound','assistant_release_outbound')
   AND has_function_privilege(role_name,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'handoff bypass grants'; END IF;
 SELECT owner_id INTO STRICT agent FROM public.clubs WHERE id=a;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,finished_at)
 VALUES('111:71',a,81,'vi','[]',true,'accepted',71,clock_timestamp());
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,finished_at,offer_key,support_outcome)
 VALUES('111:72',a,81,'vi','[]',false,'accepted',72,clock_timestamp(),'111:71','waiting');
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key)
 VALUES(a,111,81,'111:71','111:72') RETURNING id INTO ticket;
 PERFORM public.assistant_reminder_set(a,111,81,11,sec,ref,'vi',true);
 live:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 PERFORM public.assistant_reminder_claim(a,111);
 BEGIN
   UPDATE public.assistant_support_cases SET state='assigned',assigned_to=agent WHERE id=ticket;
   IF public.assistant_reminder_authorize(a,111,live) IS NOT NULL
   THEN RAISE EXCEPTION 'reminder allowed during takeover'; END IF;
   IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE attempt=live AND state='suppressed'
       AND authorized_at IS NULL AND finished_at IS NOT NULL)
   THEN RAISE EXCEPTION 'suppression receipt missing'; END IF;
   RAISE SQLSTATE 'ZX031';
 EXCEPTION WHEN SQLSTATE 'ZX031' THEN NULL; END;
 IF public.assistant_reminder_authorize(a,111,live) IS NULL THEN RAISE EXCEPTION 'active claim lost'; END IF;
 PERFORM public.assistant_reminder_claim(a,111);
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE attempt=live AND state='sending')
 THEN RAISE EXCEPTION 'active send lost'; END IF;
 BEGIN
   UPDATE public.assistant_support_cases SET state='assigned',assigned_to=agent WHERE id=ticket;
   RAISE EXCEPTION 'take during authorized reminder';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
 UPDATE public.assistant_reminders SET claimed_at=now()-interval '7 minutes',
   authorized_at=now()-interval '6 minutes' WHERE attempt=live RETURNING receipt_id INTO rid;
 IF public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous replay'; END IF;
 IF EXISTS(SELECT FROM public.assistant_direct_leases WHERE outbound=live) THEN RAISE EXCEPTION 'lost reminder lease'; END IF;
 UPDATE public.assistant_support_cases SET state='assigned',assigned_to=agent WHERE id=ticket;
 SELECT finished_at INTO STRICT closed FROM public.assistant_reminders
 WHERE receipt_id=rid AND attempt=live AND state='unknown' AND message_id IS NULL;
 IF closed IS NULL OR public.assistant_reminder_finish(a,111,live,'accepted',123)
 OR public.assistant_reminder_set(a,111,81,12,sec,ref,'vi',true) IS NOT NULL
 OR public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'ambiguous receipt overwritten'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_reminders WHERE receipt_id=rid AND finished_at=closed AND state='unknown')
 THEN RAISE EXCEPTION 'unknown outcome drift'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS orphan scope, staff-first suppression, send-first exclusion, unknown release, late receipt and replay';
