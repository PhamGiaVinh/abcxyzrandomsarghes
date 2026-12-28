-- Rollback: drop trigger assistant_capture_returns then its function. Preserve frozen reports.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_returns() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 zone_name text:=NEW.report->>'timezone'; summary jsonb;
BEGIN
 -- Only cohorts reaching each maturity date today. No booking or chat proxies.
 WITH visits AS (
 SELECT e.player_id AS actor,e.checked_in_at AS at_time,'entry:'||e.id AS ref
 FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id
 WHERE t.club_id=NEW.club_id AND e.checked_in_at<hi AND e.player_id IS NOT NULL
 UNION ALL
 SELECT l.actor,o.shipped_at,'food:'||o.id
 FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=NEW.club_id
 JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=l.club_id AND r.player_id=l.actor
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=l.club_id AND o.client_request_id='assistant:'||q.id::text
 WHERE q.confirmed_at<=o.shipped_at AND o.paid_at<=o.shipped_at AND o.shipped_at<hi
 AND (o.cancelled_at IS NULL OR o.cancelled_at>=hi)
 ), days AS (
 SELECT actor,((at_time AT TIME ZONE zone_name)-interval '6 hours')::date AS d,ref,at_time FROM visits
 ), ranked AS (
 SELECT *,min(d) OVER(PARTITION BY actor) AS first_day FROM days
 ), people AS (
 SELECT NEW.business_day-first_day AS horizon,actor,
 (array_agg(ref ORDER BY at_time,ref))[1] AS first_ref,
 (array_agg(ref ORDER BY at_time,ref) FILTER(WHERE d>first_day))[1] AS repeat_ref
 FROM ranked WHERE NEW.business_day-first_day IN (7,30,90) GROUP BY actor,first_day
 ), cohorts AS (
 SELECT horizon,jsonb_agg(jsonb_build_object('first',first_ref,'repeat',repeat_ref) ORDER BY first_ref) AS refs
 FROM people GROUP BY horizon
 )
 SELECT '{"7":[],"30":[],"90":[]}'::jsonb||coalesce(jsonb_object_agg(horizon,refs),'{}'::jsonb)
 INTO summary FROM cohorts;
 NEW.report:=NEW.report||jsonb_build_object('returns',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_returns() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_returns BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_returns();
COMMIT;
