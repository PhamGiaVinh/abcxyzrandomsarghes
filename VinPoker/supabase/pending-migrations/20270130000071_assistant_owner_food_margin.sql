-- Drain private digest workers before changing the claim. No new recipients or delivery attempts.
BEGIN;
CREATE FUNCTION public.assistant_owner_food_margin(p_club uuid,p_day date,p_revision integer,p_revenue jsonb)
RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path='' AS $$
 SELECT jsonb_build_object(
   'bot',jsonb_build_object('cost',m#>'{bot,cost}','difference',m#>'{bot,difference}'),
   'assisted',jsonb_build_object('cost',m#>'{assisted,cost}','difference',m#>'{assisted,difference}'))
 FROM public.assistant_owner_support_days d
 JOIN public.clubs c ON c.id=d.club_id AND c.status='approved'
 JOIN public.assistant_daily_optins o ON o.club_id=c.id AND o.owner_id=c.owner_id AND o.digest_v2_enabled
 CROSS JOIN LATERAL (SELECT d.report->'foodMargins' AS m) saved
 WHERE d.club_id=p_club AND d.business_day=p_day AND d.revision=p_revision
   AND d.digest_v2 @> jsonb_build_object('schema_version',2,'club_id',p_club,'snapshot_version',p_revision,
     'artifact_id',d.operating_sources->'artifact',
     'content_payload',jsonb_build_object('business_date',p_day,'effective_timezone',d.report->'timezone'))
   AND d.report->'crmSource' @> jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision)
   AND d.report#>>'{crmSource,readAt}'=d.digest_v2->>'source_as_of'
   AND d.report->>'start'=d.digest_v2#>>'{content_payload,window_start_utc}'
   AND d.report->>'endExclusive'=d.digest_v2#>>'{content_payload,window_end_utc}'
   AND jsonb_typeof(m)='object' AND m=public.assistant_food_margin(d.report,d.operating_sources)
   AND p_revenue=public.assistant_owner_food_revenue(d.report);
$$;
REVOKE ALL ON FUNCTION public.assistant_owner_food_margin(uuid,date,integer,jsonb) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_food_margin;
REVOKE ALL ON FUNCTION public.assistant_claim_before_food_margin(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; margins jsonb;
BEGIN
 job:=public.assistant_claim_before_food_margin(p_club,p_bot);
 -- 057 records V2 scope from the tournament cohort and rechecks opt-in before dispatch.
 IF job IS NULL OR NOT (job ? 'tourCohort' AND job ? 'foodRevenue') THEN RETURN job; END IF;
 margins:=public.assistant_owner_food_margin(p_club,(job->>'day')::date,(job->>'revision')::integer,job->'foodRevenue');
 IF margins IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('foodMargins',margins);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
