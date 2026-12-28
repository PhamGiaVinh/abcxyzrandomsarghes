-- Roll back atomically by dropping the trigger and wrapper and renaming
-- assistant_claim_before_bundles to assistant_owner_claim with service_role execute.
-- Keep all frozen reports. Per-order counts and financial sources are unchanged.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_bundles() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb;
BEGIN
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RAISE invalid_parameter_value; END IF;
 WITH events AS (
 SELECT b.journey,coalesce(b.result->>'status','EXPIRED') AS state,
 CASE WHEN b.result IS NULL OR b.result->>'status'='EXPIRED' THEN b.expires_at
 ELSE coalesce((b.result->>'checked_at')::timestamptz,(b.result#>>'{services,checked_at}')::timestamptz) END AS at_time
 FROM public.assistant_links l JOIN public.assistant_journeys j ON j.binding=l.id
 JOIN public.assistant_bundles b ON b.journey=j.id WHERE l.club_id=NEW.club_id
 ), cohort AS (
 SELECT * FROM events WHERE at_time>=lo AND at_time<hi
 )
 SELECT jsonb_build_object('undatedSources',(
 SELECT coalesce(jsonb_agg(journey ORDER BY journey),'[]'::jsonb) FROM events WHERE at_time IS NULL),
 'counts',jsonb_build_object('undated',(SELECT count(*) FROM events WHERE at_time IS NULL),
 'confirmed',count(*) FILTER(WHERE state='CONFIRMED'),
 'partial',count(*) FILTER(WHERE state='PARTIALLY_CONFIRMED'),
 'review',count(*) FILTER(WHERE state='NEEDS_REVIEW'),
 'expired',count(*) FILTER(WHERE state='EXPIRED'),
 'cancelled',count(*) FILTER(WHERE state='CANCELLED')),
 'sources',coalesce(jsonb_object_agg(journey,jsonb_build_object('status',state,'at',at_time)),'{}'::jsonb))
 INTO summary FROM cohort;
 NEW.report:=jsonb_set(NEW.report,'{bundles}',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_bundles() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_bundles BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_bundles();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_bundles;
REVOKE ALL ON FUNCTION public.assistant_claim_before_bundles(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb;
BEGIN
 job:=public.assistant_claim_before_bundles(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{bundles,counts}' INTO STRICT counts FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF counts IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('bundles',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
