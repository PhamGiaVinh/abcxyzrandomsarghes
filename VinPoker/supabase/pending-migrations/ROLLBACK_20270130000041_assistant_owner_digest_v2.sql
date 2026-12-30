-- Disable capture and reads. Keep frozen evidence, including any old versions.
BEGIN;
DROP FUNCTION public.assistant_owner_digest_v2(uuid,date,integer);
DROP TRIGGER assistant_capture_owner_digest_v2 ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_capture_owner_digest_v2();
DROP FUNCTION public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz);
UPDATE public.assistant_daily_optins SET digest_v2_enabled=false WHERE digest_v2_enabled;
COMMIT;
