-- Current owner measurements, not a sum of delivery receipts. Pin the
-- business-day revisions and use one pre-period reference window throughout.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_effort;
REVOKE ALL ON FUNCTION public.assistant_period_before_effort(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; effort jsonb; first_day date;
BEGIN
 result:=public.assistant_period_before_effort(p_club,p_day,p_period);
 IF result#>>'{metrics,verified}' IS NULL OR result#>>'{metrics,closed}' IS NULL THEN RETURN result; END IF;
 first_day:=(result->>'from')::date;
 IF first_day<date '0001-01-31' THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,s.revision,d.report r
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
   WHERE jsonb_typeof(d.report->'verifiedCases')='object'
     AND jsonb_array_length(d.report#>'{sources,closed}')=(d.report->>'closed')::int
 ), expected AS MATERIALIZED (
   SELECT day,revision,id,false ai FROM days CROSS JOIN LATERAL jsonb_array_elements_text(r#>'{sources,closed}') x(id)
   WHERE NOT coalesce((r->'closedForRelink') ? id,false)
   UNION ALL
   SELECT day,revision,jsonb_object_keys(r->'verifiedCases'),true FROM days
 ), reports AS MATERIALIZED (
   SELECT day,revision,public.assistant_compute_work(p_club,day,revision,first_day-30,first_day-1) w
   FROM (SELECT DISTINCT day,revision FROM expected) active
 ), measured AS MATERIALIZED (
   SELECT day,revision,c->>'id' id,c FROM reports CROSS JOIN LATERAL jsonb_array_elements(w->'cases') c
 ), daily AS (
   SELECT day,revision,count(*) cases,count(*) FILTER(WHERE ai) ai,count(*) FILTER(WHERE c ? 'previous') followups,
     count(*) FILTER(WHERE c->>'kind' IS NULL) missing_time,
     count(*) FILTER(WHERE c->>'kind' IS NOT NULL AND c->>'saved' IS NULL) missing_sample,
     CASE WHEN count(c->>'saved')=count(*) THEN sum((c->>'saved')::numeric) END saved
   FROM expected JOIN measured USING(day,revision,id) GROUP BY day,revision
 )
 SELECT jsonb_build_object('from',first_day-30,'until',first_day-1,
   'cases',coalesce(sum(cases),0),'ai',coalesce(sum(ai),0),'followups',coalesce(sum(followups),0),
   'samples',(SELECT count(DISTINCT sample) FROM reports CROSS JOIN LATERAL jsonb_object_keys(w->'sampleEvidence') x(sample)),
   'missingTime',coalesce(sum(missing_time),0),'missingSample',coalesce(sum(missing_sample),0),
   'savedSeconds',CASE WHEN count(saved)=count(*) THEN sum(saved) END,
   'days',coalesce(jsonb_agg(jsonb_build_object('day',day,'revision',revision,'cases',cases,'ai',ai,
     'followups',followups,'missingTime',missing_time,'missingSample',missing_sample,'savedSeconds',saved)
     ORDER BY day),'[]'::jsonb))
 INTO effort FROM daily
 HAVING (SELECT count(*) FROM days)=jsonb_array_length(result->'sources')
   AND (SELECT count(*)=count(id) AND count(*)=count(DISTINCT id)
       AND count(*)=count(e.ai) AND count(*)=count(m.c)
     FROM expected e FULL JOIN measured m USING(day,revision,id))
   AND NOT EXISTS(SELECT FROM measured WHERE c->>'kind' IS NOT NULL
     GROUP BY c->>'kind',c->>'locale',c->>'complexity' HAVING count(DISTINCT c->'samples')>1);
 IF effort IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('effort',effort);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
