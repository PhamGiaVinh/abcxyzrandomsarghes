-- After 071/072. USD nano per token, rounded upward once per request to USD micros.
BEGIN;
ALTER TABLE public.assistant_model_calls
 ADD COLUMN prompt_nano bigint,
 ADD COLUMN completion_nano bigint,
 ADD COLUMN prompt_tokens bigint,
 ADD COLUMN completion_tokens bigint,
 ADD CONSTRAINT assistant_metered_usage CHECK (
  CASE WHEN prompt_nano IS NULL THEN
   completion_nano IS NULL AND prompt_tokens IS NULL AND completion_tokens IS NULL
  ELSE
   completion_nano IS NOT NULL AND prompt_nano BETWEEN 0 AND 9007199254740991
   AND completion_nano BETWEEN 0 AND 9007199254740991 AND prompt_nano+completion_nano>0
   AND CASE WHEN actual IS NULL THEN prompt_tokens IS NULL AND completion_tokens IS NULL
    ELSE prompt_tokens IS NOT NULL AND completion_tokens IS NOT NULL
     AND prompt_tokens BETWEEN 0 AND 9007199254740991 AND completion_tokens BETWEEN 0 AND 9007199254740991
     AND prompt_tokens+completion_tokens<=9007199254740991
     AND actual=div(prompt_nano::numeric*prompt_tokens+completion_nano::numeric*completion_tokens+999,1000)
   END
  END
 );

CREATE FUNCTION public.assistant_reserve_model(p_club uuid,p_dept text,p_model text,p_id uuid,p_max bigint,
 p_prompt_nano bigint,p_completion_nano bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_prompt_nano IS NULL OR p_completion_nano IS NULL
 OR p_prompt_nano NOT BETWEEN 0 AND 9007199254740991 OR p_completion_nano NOT BETWEEN 0 AND 9007199254740991
 OR (p_prompt_nano=0 AND p_completion_nano=0) THEN RETURN false; END IF;
 IF public.assistant_reserve_model(p_club,p_dept,p_model,p_id,p_max) IS NOT TRUE THEN RETURN false; END IF;
 UPDATE public.assistant_model_calls SET prompt_nano=p_prompt_nano,completion_nano=p_completion_nano
 WHERE club_id=p_club AND request_id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing model hold'; END IF;
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_settle_model(p_club uuid,p_id uuid,p_actual bigint,
 p_prompt_tokens bigint,p_completion_tokens bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.assistant_model_calls;
BEGIN
 IF p_actual IS NULL OR p_actual NOT BETWEEN 0 AND 9007199254740991
 OR p_prompt_tokens IS NULL OR p_completion_tokens IS NULL
 OR p_prompt_tokens NOT BETWEEN 0 AND 9007199254740991 OR p_completion_tokens NOT BETWEEN 0 AND 9007199254740991
 THEN RETURN false; END IF;
 IF p_prompt_tokens+p_completion_tokens>9007199254740991 THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-cost:'||p_club::text,0));
 SELECT * INTO c FROM public.assistant_model_calls WHERE club_id=p_club AND request_id=p_id FOR UPDATE;
 IF NOT FOUND OR c.prompt_nano IS NULL OR
 p_actual<>div(c.prompt_nano::numeric*p_prompt_tokens+c.completion_nano::numeric*p_completion_tokens+999,1000)
 THEN RETURN false; END IF;
 IF c.actual IS NOT NULL THEN
   RETURN c.actual=p_actual AND c.prompt_tokens=p_prompt_tokens AND c.completion_tokens=p_completion_tokens;
 END IF;
 UPDATE public.assistant_model_calls SET actual=p_actual,settled_at=clock_timestamp(),
 prompt_tokens=p_prompt_tokens,completion_tokens=p_completion_tokens
 WHERE club_id=p_club AND request_id=p_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint),
 public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint),
 public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint) TO service_role;

-- One statement, so totals and item evidence use the same snapshot.
ALTER FUNCTION public.assistant_cost_report(uuid,date) RENAME TO assistant_cost_report_before_usage;
REVOKE ALL ON FUNCTION public.assistant_cost_report_before_usage(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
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
 count(*) FILTER(WHERE actual>reserved) AS overruns,jsonb_agg(request_id ORDER BY request_id) AS requests,
 coalesce(jsonb_object_agg(request_id,jsonb_build_object(
  'tariff','usd-nano-v1/'||prompt_nano||'/'||completion_nano,
  'promptNano',prompt_nano,'completionNano',completion_nano,
  'promptTokens',prompt_tokens,'completionTokens',completion_tokens,
  'actualMicros',actual::text,'reservedMicros',reserved::text
 )) FILTER(WHERE prompt_nano IS NOT NULL),'{}') AS usage
 FROM public.assistant_model_calls WHERE club_id=p_club AND business_day BETWEEN m AND p_day
 GROUP BY business_day,dept,model
 )
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY business_day,dept,model),'[]') INTO rows_json FROM totals t;
 RETURN jsonb_build_object('club',p_club,'day',p_day,'currency','USD','monthToDate',rows_json);
END $$;
REVOKE ALL ON FUNCTION public.assistant_cost_report(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_cost_report(uuid,date) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
