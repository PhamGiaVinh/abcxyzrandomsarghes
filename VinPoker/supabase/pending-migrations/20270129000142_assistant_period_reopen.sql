-- After 139 and 141. Roll back by dropping the new wrapper, restoring
-- the prior function name and granting EXECUTE to authenticated again.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_reopen;
REVOKE ALL ON FUNCTION public.assistant_period_before_reopen(uuid,date,text)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; totals jsonb;
BEGIN
 result:=public.assistant_period_before_reopen(p_club,p_day,p_period);
 IF jsonb_typeof(result->'metrics') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 -- Use the same locked owner scope, date range and revisions as the base report.
 WITH days AS MATERIALIZED (
   SELECT d.report->'staffReopen7' AS cohort, public.assistant_queue_counts(d.report) AS q
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club
     AND d.business_day=s.day AND d.revision=s.revision
 ), measured AS MATERIALIZED (
   SELECT * FROM days WHERE q ? 'reopenEligible'
 ), ids AS (
   SELECT jsonb_array_elements_text((cohort->'eligible')||(cohort->'unobserved')) AS id FROM measured
   UNION ALL
   SELECT p.value FROM measured CROSS JOIN LATERAL jsonb_each_text(cohort->'reopened') p
 )
 SELECT jsonb_build_object('eligible',sum((q->>'reopenEligible')::bigint),
   'reopened',sum((q->>'reopened')::bigint),'unobserved',sum((q->>'reopenExcluded')::bigint))
 INTO totals FROM measured
 HAVING count(*)=jsonb_array_length(result->'sources') AND count(*)>0
   AND (SELECT count(*)=count(DISTINCT id) FROM ids);
 IF totals IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('staffReopen7',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
COMMIT;
