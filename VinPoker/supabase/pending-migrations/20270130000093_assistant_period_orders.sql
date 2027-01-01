-- Count service orders on the same saved revisions as the existing Owner rollup.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_orders;
REVOKE ALL ON FUNCTION public.assistant_period_before_orders(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; days jsonb; invalid text[]; service text;
BEGIN
 result:=public.assistant_period_before_orders(p_club,p_day,p_period);
 IF jsonb_typeof(result->'metrics') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 WITH daily AS MATERIALIZED (
   SELECT s.day,s.revision,d.report r FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   LEFT JOIN public.assistant_owner_support_days d
     ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
 ), groups AS MATERIALIZED (
   SELECT day,revision,k,ids FROM daily CROSS JOIN LATERAL (VALUES
     ('registrations',r#>'{registrations,bot}'),('rooms',r#>'{bookings,rooms}'),
     ('rides',r#>'{bookings,rides}'),('meals',r#>'{food,created}')
   ) g(k,ids)
 ), items AS (
   SELECT k,id FROM groups CROSS JOIN LATERAL
     jsonb_array_elements_text(CASE WHEN k<>'rooms' THEN ids END) a(id)
   UNION ALL
   SELECT k,id FROM groups CROSS JOIN LATERAL
     jsonb_object_keys(CASE WHEN k='rooms' THEN ids END) o(id)
 ), bad AS (
   SELECT k FROM items GROUP BY k HAVING count(*)<>count(DISTINCT id)
     OR bool_or(id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
   UNION
   SELECT k FROM groups WHERE ids IS NULL OR result#>>ARRAY['metrics',k] IS NULL
 ), counts AS (
   SELECT day,revision,jsonb_object_agg(k,CASE WHEN k='rooms' THEN (SELECT count(*) FROM jsonb_object_keys(ids))
     ELSE jsonb_array_length(ids) END) totals FROM groups GROUP BY day,revision
 )
 SELECT jsonb_agg(totals||jsonb_build_object('day',day,'revision',revision) ORDER BY day),
   ARRAY(SELECT k FROM bad) INTO days,invalid FROM counts;
 -- Keep independently verified categories visible, never publish a partial total.
 IF cardinality(invalid)>0 THEN
   FOREACH service IN ARRAY invalid LOOP
     result:=jsonb_set(result,ARRAY['metrics',service],'null'::jsonb);
   END LOOP;
   RETURN result;
 END IF;
 RETURN result||jsonb_build_object('orderDays',days);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
