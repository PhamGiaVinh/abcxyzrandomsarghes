-- After 120 and 138. Rollback: drop this wrapper, restore the original
-- assistant_owner_period name and its authenticated grant. No data writes.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_intake;
REVOKE ALL ON FUNCTION public.assistant_period_before_intake(uuid,date,text)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; summary jsonb;
BEGIN
 -- Keeps the original owner check, lock, timezone and continuity checks.
 result:=public.assistant_period_before_intake(p_club,p_day,p_period);
 IF jsonb_typeof(result->'metrics') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 -- Pin every lookup to the exact revision already disclosed by the reader.
 WITH days AS MATERIALIZED (
   SELECT d.report AS r,public.assistant_queue_counts(d.report) AS q
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club
     AND d.business_day=s.day AND d.revision=s.revision
 ), evidence AS (
   SELECT count(*) AS n,count(DISTINCT c.key) AS ids,count(DISTINCT c.value->>'source') AS events
   FROM days CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(r->'standaloneCases')='object'
     THEN r->'standaloneCases' ELSE '{}'::jsonb END) c
 ), totals AS (
   SELECT count(*)=jsonb_array_length(result->'sources') AND bool_and((
     q ? 'intakeTotal' OR (
       NOT (r ? 'standaloneCases') AND q ? 'staffRequests' AND jsonb_typeof(r->'verifiedCases')='object'
       AND r->'activity' = '{"contacts":[],"answers":[],"offers":[],"unconfirmed":[],"decisions":[],"clarifications":[]}'
     )) IS TRUE) AS complete,
     coalesce(sum((q->>'intakeTotal')::bigint),0) AS total,
     coalesce(sum((q->>'intakeVerified')::bigint),0) AS verified,
     coalesce(sum((q->>'intakeStaff')::bigint),0) AS staff,
     coalesce(sum((q->>'intakeOpen')::bigint),0) AS pending,
     coalesce(sum((q->>'intakeUnknown')::bigint),0) AS uncertain
   FROM days
 )
 SELECT jsonb_build_object('total',total,'verified',verified,'staff',staff,'open',pending,'unknown',uncertain)
 INTO summary FROM totals CROSS JOIN evidence
 WHERE complete AND n=ids AND n=events AND total=n AND total=verified+staff+pending+uncertain;
 IF summary IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('intake',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
COMMIT;
