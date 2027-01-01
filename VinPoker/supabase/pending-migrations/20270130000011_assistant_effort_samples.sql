-- After 095. Store only the matched references, once per report.
BEGIN;
ALTER FUNCTION public.assistant_compute_work(uuid,date,integer,date,date) RENAME TO assistant_work_before_samples;
CREATE FUNCTION public.assistant_compute_work(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb; evidence jsonb;
BEGIN
 result:=public.assistant_work_before_samples(p_club,p_day,p_revision,p_from,p_until);
 WITH refs AS (
   SELECT DISTINCT value_id::uuid AS id
   FROM jsonb_array_elements(result->'cases') c
   CROSS JOIN LATERAL jsonb_array_elements_text(nullif(c->'samples','null'::jsonb)) sample(value_id)
 )
 SELECT coalesce(jsonb_object_agg(s.sample_id,jsonb_build_object(
   'day',s.worked_on,'seconds',s.seconds,'kind',s.kind,'locale',s.locale,'complexity',s.complexity
 )),'{}'::jsonb) INTO evidence
 FROM refs JOIN public.assistant_work_samples s ON s.club_id=p_club AND s.sample_id=refs.id
 WHERE s.worked_on BETWEEN p_from AND p_until;
 RETURN result||jsonb_build_object('sampleEvidence',evidence);
END $$;
REVOKE ALL ON FUNCTION public.assistant_compute_work(uuid,date,integer,date,date),
 public.assistant_work_before_samples(uuid,date,integer,date,date) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
