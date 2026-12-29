-- Roll back webhook first. Preserve links and frozen report evidence.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint) FROM service_role;
DROP TRIGGER assistant_link_direct_turn ON public.assistant_replies;
DROP TRIGGER assistant_capture_webhook_intake_usage_turns ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_turns(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
