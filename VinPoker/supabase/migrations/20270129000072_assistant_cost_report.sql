-- Rollback: revoke report access. Costs follow the operating day of reservation.
BEGIN;
CREATE FUNCTION public.assistant_cost_report(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m date; rows_json jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_day IS NULL OR NOT isfinite(p_day) THEN RAISE invalid_parameter_value; END IF;
 m:=date_trunc('month',p_day::timestamp)::date;
 WITH totals AS (
 SELECT business_day,dept,model,count(*) AS calls,count(actual) AS settled,
 sum(actual)::text AS actual_micros,coalesce(sum(reserved) FILTER(WHERE actual IS NULL),0)::text AS held_micros,
 count(*) FILTER(WHERE actual>reserved) AS overruns,jsonb_agg(request_id ORDER BY request_id) AS requests
 FROM public.assistant_model_calls WHERE club_id=p_club AND business_day BETWEEN m AND p_day
 GROUP BY business_day,dept,model
 )
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY business_day,dept,model),'[]') INTO rows_json FROM totals t;
 RETURN jsonb_build_object('club',p_club,'day',p_day,'currency','USD','monthToDate',rows_json);
END $$;
REVOKE ALL ON FUNCTION public.assistant_cost_report(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_cost_report(uuid,date) TO authenticated;
COMMIT;
