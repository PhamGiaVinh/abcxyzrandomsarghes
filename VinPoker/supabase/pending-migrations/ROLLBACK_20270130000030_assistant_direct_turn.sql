-- Stop customer ingress and drain all turns first. Keep every business receipt.
BEGIN;
LOCK TABLE public.assistant_direct_leases IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.assistant_direct_leases WHERE expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'customer turns still active'; END IF;
END $$;
DROP TRIGGER assistant_guard_direct_take ON public.assistant_support_cases;
DROP FUNCTION public.assistant_guard_direct_take();
DROP FUNCTION public.assistant_direct_begin(uuid,bigint,bigint);
DROP FUNCTION public.assistant_direct_end(uuid,bigint,bigint,uuid);
DROP TABLE public.assistant_direct_leases;
NOTIFY pgrst,'reload schema';
COMMIT;
