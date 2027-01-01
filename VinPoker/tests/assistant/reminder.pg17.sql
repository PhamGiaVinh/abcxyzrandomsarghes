BEGIN;
DO $$
DECLARE a uuid; ref text; at_sec bigint:=floor(extract(epoch FROM statement_timestamp()));
 token uuid; tour uuid; original timestamptz;
BEGIN
 SELECT club_id,upper(reference_code),tournament_id INTO STRICT a,ref,tour FROM public.tournament_registrations;
 SELECT start_time INTO original FROM public.tournaments WHERE id=tour;
 IF NOT EXISTS(SELECT FROM public.tournaments WHERE id=tour AND status::text IN ('scheduled','upcoming','active') AND live_status::text='registering') THEN
   RAISE EXCEPTION 'unexpected initial tournament state %',(SELECT status::text||'/'||live_status::text FROM public.tournaments WHERE id=tour);
 END IF;
 IF has_table_privilege('authenticated','public.assistant_reminders','SELECT')
 OR EXISTS(SELECT FROM pg_proc WHERE proname LIKE 'assistant_reminder_%'
   AND (has_function_privilege('authenticated',oid,'EXECUTE') OR has_function_privilege('anon',oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'reminder access'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_reminder_set(a,111,82,1,at_sec,ref,'vi',true) IS NOT NULL
 OR public.assistant_reminder_set(gen_random_uuid(),111,81,1,at_sec,ref,'vi',true) IS NOT NULL
 OR public.assistant_reminder_set(a,111,81,1,at_sec-600,ref,'vi',true) IS NOT NULL
 OR public.assistant_reminder_set(a,111,81,1,at_sec,ref,'vi',true) IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'scope or consent'; END IF;
 IF public.assistant_reminder_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 token:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 IF token IS NULL OR public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'double claim'; END IF;
 IF public.assistant_reminder_set(a,111,81,3,at_sec,ref,'vi',false) IS DISTINCT FROM 'off'
 OR public.assistant_reminder_set(a,111,81,2,at_sec,ref,'vi',true) IS DISTINCT FROM 'duplicate'
 OR public.assistant_reminder_authorize(a,111,token) IS NOT NULL
 OR public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'withdrawal'; END IF;
 PERFORM public.assistant_reminder_set(a,111,81,4,at_sec,ref,'vi',true);
 token:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 RESET ROLE;
 UPDATE public.tournaments SET start_time=original+interval '1 hour' WHERE id=tour;
 IF token IS NULL OR public.assistant_reminder_authorize(a,111,token) IS NOT NULL THEN RAISE EXCEPTION 'rescheduled'; END IF;
 PERFORM public.assistant_reminder_set(a,111,81,5,at_sec,ref,'vi',true);
 IF public.assistant_reminder_claim(a,111) IS NOT NULL THEN RAISE EXCEPTION 'too early'; END IF;
 UPDATE public.tournaments SET start_time=original WHERE id=tour;
 PERFORM public.assistant_reminder_set(a,111,81,6,at_sec,ref,'vi',true);
 token:=(public.assistant_reminder_claim(a,111)->>'attempt')::uuid;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE club_id=a;
 IF token IS NULL THEN RAISE EXCEPTION 'missing claim before revoke'; END IF;
 IF public.assistant_reminder_authorize(a,111,token) IS NOT NULL THEN RAISE EXCEPTION 'authorized after revoke'; END IF;
 IF EXISTS(SELECT FROM public.assistant_reminders WHERE state IN ('queued','claimed','sending'))
 THEN RAISE EXCEPTION 'revocation left live work'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS consent ordering, private grants, wrong actor, wrong club, bot, withdrawal, reschedule, timing and unlink after claim';
