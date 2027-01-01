-- Deploy before webhook. Roll back Edge first, then revoke this overload.
-- Original six-argument RPC remains for contextual replies and old clients.
BEGIN;
CREATE TABLE public.assistant_request_intake(
 case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_key text NOT NULL UNIQUE REFERENCES public.assistant_replies(event_key)
);
ALTER TABLE public.assistant_request_intake ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_request_intake FROM PUBLIC,anon,authenticated,service_role;

-- Only a fresh insert can create a case, even if concurrent retries switch
-- between the contextual and standalone paths. No direct client writes.
CREATE FUNCTION public.assistant_capture_intake() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 INSERT INTO public.assistant_request_intake(event_key) VALUES(NEW.event_key);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_intake() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_intake AFTER INSERT ON public.assistant_replies
 FOR EACH ROW WHEN (NEW.event_key=current_setting('vinpoker.intake_event',true))
 EXECUTE FUNCTION public.assistant_capture_intake();

CREATE FUNCTION public.assistant_queue_reply(p_club uuid,p_key text,p_chat bigint,p_locale text,
 p_sources jsonb,p_staff boolean,p_standalone boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_standalone IS NOT TRUE THEN RAISE invalid_parameter_value; END IF;
 PERFORM set_config('vinpoker.intake_event',p_key,true);
 PERFORM public.assistant_queue_reply(p_club,p_key,p_chat,p_locale,p_sources,p_staff);
 PERFORM set_config('vinpoker.intake_event','',true);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,boolean)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,boolean)
 TO service_role;
COMMIT;
