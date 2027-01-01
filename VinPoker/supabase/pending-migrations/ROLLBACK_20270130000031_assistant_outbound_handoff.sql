BEGIN;
LOCK TABLE public.assistant_direct_leases IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.assistant_direct_leases WHERE outbound IS NOT NULL AND expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'automated sends still active'; END IF;
END $$;
DROP FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text);
DROP FUNCTION public.assistant_reminder_authorize(uuid,bigint,uuid);
ALTER FUNCTION public.assistant_campaign_before_handoff(uuid,bigint,uuid,bigint,text) RENAME TO assistant_private_authorize;
ALTER FUNCTION public.assistant_reminder_before_handoff(uuid,bigint,uuid) RENAME TO assistant_reminder_authorize;
GRANT EXECUTE ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text),
 public.assistant_reminder_authorize(uuid,bigint,uuid) TO service_role;
DROP TRIGGER assistant_campaign_release ON public.assistant_private_recipients;
DROP TRIGGER assistant_reminder_release ON public.assistant_reminders;
DROP FUNCTION public.assistant_release_outbound();
DROP FUNCTION public.assistant_hold_outbound(uuid,bigint,bigint,uuid,text);
ALTER TABLE public.assistant_direct_leases DROP CONSTRAINT assistant_outbound_unique, DROP COLUMN outbound, DROP COLUMN lane;
NOTIFY pgrst,'reload schema';
COMMIT;
