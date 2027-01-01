-- Recreate an interrupted delivery inside the disposable fixture only.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 d public.assistant_owner_deliveries;
BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
   WHERE has_function_privilege(role_name,'public.assistant_owner_claim_before_recovery(uuid,bigint)','EXECUTE'))
 THEN RAISE EXCEPTION 'owner recovery bypass'; END IF;
 SELECT * INTO STRICT d FROM public.assistant_owner_deliveries WHERE club_id=a AND bot=723 AND state='accepted';
 UPDATE public.assistant_owner_deliveries SET state='sending',message_id=NULL,finished_at=NULL WHERE attempt=d.attempt;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,723) IS NOT NULL OR
    NOT public.assistant_owner_authorize(a,723,d.attempt,721,87,d.business_day,d.revision)
 THEN RAISE EXCEPTION 'active digest disturbed'; END IF;
 RESET ROLE;
 UPDATE public.assistant_owner_deliveries SET claimed_at=statement_timestamp()-interval '6 minutes' WHERE attempt=d.attempt;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_owner_claim(b,723);
 PERFORM public.assistant_owner_claim(a,724);
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_deliveries WHERE attempt=d.attempt AND state='sending')
 THEN RAISE EXCEPTION 'wrong club or bot recovered digest'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,723) IS NOT NULL THEN RAISE EXCEPTION 'digest replay'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_owner_deliveries WHERE attempt=d.attempt AND state='unknown'
   AND message_id IS NULL AND finished_at IS NOT NULL AND revision=d.revision AND business_day=d.business_day)
 THEN RAISE EXCEPTION 'stranded digest'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_authorize(a,723,d.attempt,721,87,d.business_day,d.revision)
   OR public.assistant_owner_finish(a,723,d.attempt,123)
   OR public.assistant_owner_claim(a,723) IS NOT NULL
 THEN RAISE EXCEPTION 'stale owner send or receipt'; END IF;
 RESET ROLE;
END $$;
ROLLBACK;
SELECT 'PASS owner recovery isolated by club and bot, no replay, no stale receipt';
