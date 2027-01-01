-- Rollback: restore the prior claim name and service_role grant, remove the new
-- capture trigger and function. Keep old snapshots and delivery attempts.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_service_usage() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 WITH visits AS (
   SELECT u.order_id,u.kind,u.journey,u.used_at,
     row_number() OVER (PARTITION BY l.actor ORDER BY u.used_at,u.order_id) AS position
   FROM public.assistant_service_usage u
   JOIN public.assistant_journeys j ON j.id=u.journey
   JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=u.club_id
   WHERE u.club_id=NEW.club_id
     AND u.used_at >= (NEW.report->>'start')::timestamptz
     AND u.used_at < (NEW.report->>'endExclusive')::timestamptz
 )
 SELECT jsonb_build_object(
   'accounts',count(*) FILTER(WHERE position=1),
   'rooms',count(*) FILTER(WHERE kind='room'),
   'rides',count(*) FILTER(WHERE kind='ride'),
   'orders',coalesce(jsonb_agg(jsonb_build_object('id',order_id,'kind',kind,'journey',journey,
     'used',used_at,'first',position=1) ORDER BY used_at,order_id),'[]'::jsonb))
 INTO summary FROM visits;
 NEW.report:=NEW.report||jsonb_build_object('serviceUsage',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_service_usage() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_service_usage BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_service_usage();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_usage;
REVOKE ALL ON FUNCTION public.assistant_claim_before_usage(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_before_usage(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'serviceUsage' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('serviceUsage',jsonb_build_object(
   'rooms',summary->'rooms','rides',summary->'rides','accounts',summary->'accounts'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
