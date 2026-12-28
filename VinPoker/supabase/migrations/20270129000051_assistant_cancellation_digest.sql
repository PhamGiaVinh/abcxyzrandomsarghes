-- Stop owner dispatch before reverting the claim wrapper. Retain all snapshots.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_cancellations() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb; complete boolean;
BEGIN
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RAISE invalid_parameter_value; END IF;
 -- Reconstruct the queue just before each boundary. A later decision must
 -- not leak into the earlier snapshot, including one at exactly 06:00.
 WITH cohort AS (
 SELECT r.order_id,r.journey,r.requested_at<lo AS carried,
 CASE WHEN r.decided_at IS NULL OR r.decided_at>=hi THEN 'REQUESTED' ELSE r.state END AS outcome,
 o->>'kind' AS kind,jsonb_array_length(o->'slots') AS units
 FROM public.assistant_service_cancellations r
 JOIN public.assistant_journeys j ON j.id=r.journey
 JOIN public.assistant_links l ON l.id=j.binding
 LEFT JOIN LATERAL jsonb_array_elements(j.result->'orders') o
 ON o->>'id'=r.order_id::text AND o->>'status'='CONFIRMED'
 WHERE l.club_id=NEW.club_id AND r.requested_at<hi AND (r.decided_at IS NULL OR r.decided_at>=lo)
 )
 SELECT jsonb_build_object('counts',jsonb_build_object(
 'opening',count(*) FILTER(WHERE carried),'received',count(*) FILTER(WHERE NOT carried),
 'approved',count(*) FILTER(WHERE outcome='CANCELLED'),'declined',count(*) FILTER(WHERE outcome='DECLINED'),
 'pending',count(*) FILTER(WHERE outcome='REQUESTED'),
 'nights',coalesce(sum(units) FILTER(WHERE outcome='CANCELLED' AND kind='room'),0),
 'rides',count(*) FILTER(WHERE outcome='CANCELLED' AND kind='ride')),
 'orders',coalesce(jsonb_object_agg(order_id,jsonb_build_object('journey',journey,'carried',carried,
 'outcome',outcome,'kind',kind,'units',units)),'{}'::jsonb)),
 count(*)=count(DISTINCT order_id) AND count(*) FILTER(
   WHERE (kind='ride' AND units=1) OR (kind='room' AND units BETWEEN 1 AND 32))=count(*)
 INTO summary,complete FROM cohort;
 -- A missing receipt makes this section unavailable. Keep the rest of the
 -- digest usable, without copying figures from a previous revision.
 IF NOT complete THEN NEW.report:=NEW.report-'cancellations'; RETURN NEW; END IF;
 NEW.report:=NEW.report||jsonb_build_object('cancellations',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_cancellations() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_cancellations BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_cancellations();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_with_relinks;
REVOKE ALL ON FUNCTION public.assistant_claim_with_relinks(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_with_relinks(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{cancellations,counts}' INTO STRICT totals FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF totals IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('cancellations',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
