-- After 142. Preserve the authenticated endpoint, intake and reopen wrappers.
-- Accept from:YYYY-MM-DD as an inclusive start, with p_day the inclusive end.
-- Rollback: restore the 120 reader body under its private post-139 name,
-- retaining revoked grants. No snapshots are created or changed by this reader.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_period_before_intake(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE first_day date; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_day IS NULL OR NOT isfinite(p_day) OR p_day NOT BETWEEN date '0001-01-01' AND date '9999-12-31'
 OR p_period IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF p_period IN ('week','month') THEN
   first_day:=date_trunc(p_period,p_day::timestamp)::date;
 ELSIF p_period ~ '^from:[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
   BEGIN
     first_day:=substr(p_period,6)::date;
   EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
     RAISE invalid_parameter_value;
   END;
   IF p_day-first_day NOT BETWEEN 0 AND 365 THEN RAISE invalid_parameter_value; END IF;
   p_period:='range';
 ELSE RAISE invalid_parameter_value;
 END IF;
 WITH days AS MATERIALIZED (
   SELECT first_day+n AS day,s.revision,s.report AS r
   FROM generate_series(0,p_day-first_day) n LEFT JOIN LATERAL (
     SELECT revision,report FROM public.assistant_owner_support_days
     WHERE club_id=p_club AND business_day=first_day+n ORDER BY revision DESC LIMIT 1
   ) s ON true
 ), windows AS (
   SELECT *,lag((r->>'endExclusive')::timestamptz) OVER(ORDER BY day) AS prior FROM days
 ), peers AS (
   SELECT count(DISTINCT a.chat_id) AS unique_accounts,count(*)=count(a.chat_id) AS traced
   FROM days d CROSS JOIN LATERAL jsonb_array_elements_text(d.r#>'{activity,contacts}') k(id)
   LEFT JOIN public.assistant_replies a ON a.club_id=p_club AND a.event_key=k.id
 ), totals AS (
   SELECT
     count(revision)=count(*) AND count(DISTINCT r->>'timezone')=1
     AND bool_and((r->>'timezone' IS NOT NULL AND (r->>'day')::date=day AND (r->>'revision')::int=revision
       AND (r->>'start')::timestamptz<(r->>'endExclusive')::timestamptz
       AND (day=first_day OR prior=(r->>'start')::timestamptz)) IS TRUE) AS complete,
     jsonb_agg(jsonb_build_object('day',day,'revision',revision) ORDER BY day) AS sources,
     CASE WHEN count(r->>'opened')=count(*) THEN sum((r->>'opened')::int) END AS opened,
     CASE WHEN count(r->>'closed')=count(*) THEN sum((r->>'closed')::int) END AS closed,
     max((r->>'backlog')::int) FILTER(WHERE day=p_day) AS backlog,
     count(r#>'{activity,contacts}')=count(*) AS contacts_known,
     CASE WHEN count(r#>'{activity,answers}')=count(*) THEN sum(jsonb_array_length(r#>'{activity,answers}')) END AS answers,
     CASE WHEN count(r->'verifiedCases')=count(*) THEN sum((SELECT count(*) FROM jsonb_object_keys(r->'verifiedCases'))) END AS verified,
     CASE WHEN count(r#>'{registrations,bot}')=count(*) THEN sum(jsonb_array_length(r#>'{registrations,bot}')) END AS registrations,
     CASE WHEN count(r#>'{bookings,rooms}')=count(*) THEN sum((SELECT count(*) FROM jsonb_object_keys(r#>'{bookings,rooms}'))) END AS rooms,
     CASE WHEN count(r#>'{bookings,rides}')=count(*) THEN sum(jsonb_array_length(r#>'{bookings,rides}')) END AS rides,
     CASE WHEN count(r#>'{food,created}')=count(*) THEN sum(jsonb_array_length(r#>'{food,created}')) END AS meals
   FROM windows
 )
 SELECT jsonb_build_object('club',p_club,'period',p_period,'from',first_day,'until',p_day,
   'sources',sources,'metrics',CASE WHEN complete THEN jsonb_build_object(
     'contacts',CASE WHEN contacts_known AND traced THEN unique_accounts END,
     'answers',answers,'verified',verified,'opened',opened,'closed',closed,'backlog',backlog,
     'registrations',registrations,'rooms',rooms,'rides',rides,'meals',meals) END)
 INTO result FROM totals CROSS JOIN peers;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_period_before_intake(uuid,date,text)
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
