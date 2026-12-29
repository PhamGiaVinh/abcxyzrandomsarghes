-- After 030. Drain both automated senders before installing or reverting.
BEGIN;
ALTER TABLE public.assistant_direct_leases ADD COLUMN outbound uuid, ADD COLUMN lane text,
 ADD CONSTRAINT assistant_outbound_unique UNIQUE(lane,outbound);

-- Use the existing per-conversation lock. No recipient names or message bodies in leases.
CREATE FUNCTION public.assistant_hold_outbound(p_club uuid,p_bot bigint,p_chat bigint,p_attempt uuid,p_lane text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE lease uuid;
BEGIN
 lease:=public.assistant_direct_begin(p_club,p_bot,p_chat);
 IF lease IS NULL THEN RETURN false; END IF;
 UPDATE public.assistant_direct_leases SET lane=p_lane,outbound=p_attempt WHERE token=lease;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing outbound reservation'; END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.assistant_release_outbound() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.assistant_direct_leases WHERE lane=TG_ARGV[0] AND outbound=OLD.attempt;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_hold_outbound(uuid,bigint,bigint,uuid,text),
 public.assistant_release_outbound() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_campaign_release AFTER UPDATE OF state ON public.assistant_private_recipients
FOR EACH ROW WHEN (OLD.state='sending' AND NEW.state<>'sending')
EXECUTE FUNCTION public.assistant_release_outbound('campaign');
CREATE TRIGGER assistant_reminder_release AFTER UPDATE OF state ON public.assistant_reminders
FOR EACH ROW WHEN (OLD.state='sending' AND NEW.state<>'sending')
EXECUTE FUNCTION public.assistant_release_outbound('reminder');

ALTER FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text) RENAME TO assistant_campaign_before_handoff;
ALTER FUNCTION public.assistant_reminder_authorize(uuid,bigint,uuid) RENAME TO assistant_reminder_before_handoff;
REVOKE ALL ON FUNCTION public.assistant_campaign_before_handoff(uuid,bigint,uuid,bigint,text),
 public.assistant_reminder_before_handoff(uuid,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_private_authorize(p_club uuid,p_bot bigint,p_attempt uuid,p_chat bigint,p_body text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ok boolean;
BEGIN
 ok:=public.assistant_campaign_before_handoff(p_club,p_bot,p_attempt,p_chat,p_body);
 IF ok IS NOT TRUE THEN RETURN ok; END IF;
 IF public.assistant_hold_outbound(p_club,p_bot,p_chat,p_attempt,'campaign') THEN RETURN true; END IF;
 UPDATE public.assistant_private_recipients SET state='suppressed',finished_at=clock_timestamp(),authorized_at=NULL
 WHERE attempt=p_attempt AND state='sending';
 IF NOT FOUND THEN RAISE EXCEPTION 'missing campaign attempt'; END IF;
 RETURN false;
END $$;
CREATE FUNCTION public.assistant_reminder_authorize(p_club uuid,p_bot bigint,p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target jsonb;
BEGIN
 target:=public.assistant_reminder_before_handoff(p_club,p_bot,p_attempt);
 IF target IS NULL THEN RETURN NULL; END IF;
 IF public.assistant_hold_outbound(p_club,p_bot,(target->>'chat')::bigint,p_attempt,'reminder') THEN RETURN target; END IF;
 UPDATE public.assistant_reminders SET state='suppressed',finished_at=clock_timestamp(),authorized_at=NULL
 WHERE attempt=p_attempt AND state='sending';
 IF NOT FOUND THEN RAISE EXCEPTION 'missing reminder attempt'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text),
 public.assistant_reminder_authorize(uuid,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text),
 public.assistant_reminder_authorize(uuid,bigint,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
