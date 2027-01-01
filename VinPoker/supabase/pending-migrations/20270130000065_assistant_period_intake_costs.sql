-- Same cohort as daily intake. Chat representatives are local to one business day.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_intake_costs;
REVOKE ALL ON FUNCTION public.assistant_period_before_intake_costs(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; costs jsonb;
BEGIN
 result:=public.assistant_period_before_intake_costs(p_club,p_day,p_period);
 IF jsonb_typeof(result->'intake') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,d.report r,public.assistant_queue_counts(d.report) q
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
 ), events AS MATERIALIZED (
   SELECT day,k.key id,k.value->>'source' event,k.value item,false followup
   FROM days CROSS JOIN LATERAL jsonb_each(CASE WHEN q ? 'conversations' THEN r->'intakeUsage' END) k
   UNION ALL
   SELECT day,k.value->>'case',k.key,k.value,true
   FROM days CROSS JOIN LATERAL jsonb_each(CASE WHEN q ? 'conversations' THEN r->'directTurns' END) k
 ), cases AS (
   SELECT e.day,e.id,d.r->'standaloneCases'->e.id->>'outcome'='verified' verified,
     d.r->'chatDay'->'roots'->>e.id root,
     bool_or(item->>'state'='used') used,
     count(*) FILTER(WHERE item->>'state'='pending') pending,
     count(*) FILTER(WHERE followup) turns,sum((item->>'micros')::numeric) amount
   FROM events e JOIN days d ON d.day=e.day GROUP BY e.day,e.id,verified,root
 )
 SELECT jsonb_build_object('cases',count(*),'chatDays',count(DISTINCT (day,root)),
    'turns',coalesce(sum(turns),0),'pending',coalesce(sum(pending),0),
    'without',CASE WHEN count(*) FILTER(WHERE pending>0 AND NOT used)=0 THEN count(*) FILTER(WHERE NOT used) END,
    'micros',CASE WHEN sum(pending)=0 THEN sum(amount)::text END,
    'verified',count(*) FILTER(WHERE verified),
    'verifiedMicros',CASE WHEN sum(pending) FILTER(WHERE verified)=0 THEN (sum(amount) FILTER(WHERE verified))::text END,
    'days',coalesce(jsonb_agg(DISTINCT day ORDER BY day),'[]'::jsonb))
 INTO costs FROM cases
 HAVING count(*)=(result#>>'{intake,total}')::bigint
    AND count(*) FILTER(WHERE verified)=(result#>>'{intake,verified}')::bigint
    AND (SELECT count(*)=count(DISTINCT item->>'request') AND count(*)=count(DISTINCT event) FROM events)
    AND NOT EXISTS(SELECT FROM days WHERE NOT q ? 'conversations' AND (r ? 'directTurns' OR r ? 'intakeUsage' OR r ? 'chatDay'));
 IF costs IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('intakeCosts',costs);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
