-- Preserve assigned business days and frozen settlement states. Never mix in
-- the live budget ledger or multiply calls by their associated support cases.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_costs;
REVOKE ALL ON FUNCTION public.assistant_period_before_costs(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; costs jsonb;
BEGIN
 result:=public.assistant_period_before_costs(p_club,p_day,p_period);
 IF jsonb_typeof(result->'metrics') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,d.report#>'{modelCosts,calls}' calls
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
   WHERE public.assistant_digest_model_costs(d.report->'modelCosts') IS NOT NULL
 ), items AS MATERIALIZED (
   SELECT day,c->>'request' ref,c->>'dept' dept,c->>'model' model,
     (c->>'actual')::numeric paid,(c->>'reserved')::numeric reserved
   FROM days CROSS JOIN LATERAL jsonb_array_elements(calls) c
 ), grouped AS (
   SELECT dept,model,array_agg(DISTINCT day ORDER BY day) dates,count(*) calls,count(paid) settled,
     sum(paid) actual,coalesce(sum(reserved) FILTER(WHERE paid IS NULL),0) held,
     count(*) FILTER(WHERE paid>reserved) overruns
   FROM items GROUP BY dept,model
 )
 SELECT jsonb_build_object('currency','USD','unit','micros',
   'calls',coalesce(sum(calls),0),'settled',coalesce(sum(settled),0),
   'actual',sum(actual)::text,'held',coalesce(sum(held),0)::text,'overruns',coalesce(sum(overruns),0),
   'groups',coalesce(jsonb_agg(jsonb_build_object('dept',dept,'model',model,'days',dates,
     'calls',calls,'settled',settled,'actual',actual::text,'held',held::text,'overruns',overruns)
     ORDER BY dept,model),'[]'::jsonb))
 INTO costs FROM grouped
 HAVING (SELECT count(*) FROM days)=jsonb_array_length(result->'sources')
   AND (SELECT count(*)=count(DISTINCT ref) AND count(*)=count(*) FILTER(WHERE
     dept IN ('concierge','staff','owner','marketing') AND model ~ '^[A-Za-z0-9_./:-]{1,128}$'
     AND reserved<=9007199254740991 AND (paid IS NULL OR paid<=9007199254740991)) FROM items);
 IF costs IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('modelCosts',costs);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
