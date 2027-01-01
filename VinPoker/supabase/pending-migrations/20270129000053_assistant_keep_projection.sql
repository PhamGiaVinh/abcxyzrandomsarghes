-- Rollback in one transaction: drop the wrapper and rename the previous
-- projection back. Keep the private decision ledger and existing revokes.
BEGIN;
ALTER FUNCTION public.assistant_service_projection(uuid,jsonb) RENAME TO assistant_service_cancellation_projection;
CREATE FUNCTION public.assistant_service_projection(p_journey uuid,p_original jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE projected jsonb:=public.assistant_service_cancellation_projection(p_journey,p_original);
BEGIN
 IF projected->>'id' IS DISTINCT FROM p_journey::text OR projected->'orders' IS NULL THEN RETURN projected; END IF;
 IF EXISTS(SELECT FROM public.assistant_journey_keeps WHERE journey=p_journey) THEN
   RETURN projected||'{"keep_state":"recorded"}'::jsonb;
 ELSIF EXISTS(SELECT FROM public.assistant_service_cancellations WHERE journey=p_journey AND state<>'DECLINED') THEN
   RETURN projected||'{"keep_state":"unavailable"}'::jsonb;
 END IF;
 RETURN projected;
END $$;
REVOKE ALL ON FUNCTION public.assistant_service_projection(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
