-- Count only the confirmed registration subset of the frozen Finance comparison.
-- No amounts, receipt IDs, names or guest keys leave the database for this group.
BEGIN;
CREATE FUNCTION public.assistant_owner_tour_cohort(src jsonb, metrics jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE summary jsonb; review constant jsonb:='{"review":true}';
BEGIN
 IF jsonb_typeof(src->'guests') IS DISTINCT FROM 'array'
   OR jsonb_typeof(src->'finance') IS DISTINCT FROM 'array' THEN RETURN review; END IF;
 WITH tours AS (
   SELECT (f->>'tour')::uuid AS tour,f FROM jsonb_array_elements(src->'finance') f
 ), bot AS (
   SELECT tour,x::uuid AS id FROM tours CROSS JOIN LATERAL jsonb_array_elements_text(f#>'{bot,ids}') x
 ), regs AS (
   SELECT guest,(r->>'id')::uuid AS id,(r->>'tour')::uuid AS tour,
     (r#>>'{fees,rake}')::bigint AS rake,(r#>>'{fees,service}')::bigint AS service,
     r#>'{fees,receipts}' AS receipts,r->'entries' AS entries,
     EXISTS(SELECT FROM jsonb_array_elements(r->'entries') e WHERE e->'present'='true'::jsonb) AS present
   FROM jsonb_array_elements(src->'guests') WITH ORDINALITY AS g(rows,guest)
   CROSS JOIN LATERAL jsonb_array_elements(g.rows) r
 ), billed AS (
   SELECT r.*,b.id IS NOT NULL AS attributed FROM regs r LEFT JOIN bot b USING(tour,id)
 ), totals AS (
   SELECT tour,count(*) AS buys,sum(rake) AS rake,sum(service) AS service,
     count(*) FILTER(WHERE attributed) AS n,
     coalesce(sum(rake) FILTER(WHERE attributed),0) AS bot_rake,
     coalesce(sum(service) FILTER(WHERE attributed),0) AS bot_service
   FROM billed GROUP BY tour
 )
 SELECT jsonb_build_object('guests',count(DISTINCT guest) FILTER(WHERE attributed),
   'registrations',count(*) FILTER(WHERE attributed),
   'attended',count(DISTINCT guest) FILTER(WHERE attributed AND present))
 INTO summary FROM billed
 HAVING count(*)=count(DISTINCT id) AND count(DISTINCT guest)=jsonb_array_length(src->'guests')
   AND count(*) FILTER(WHERE attributed)=(SELECT count(*) FROM bot)
   AND (SELECT count(*)=count(DISTINCT tour) FROM tours)
   AND NOT EXISTS(SELECT FROM billed WHERE (rake>=0 AND service>=0 AND jsonb_array_length(receipts)>0
      AND jsonb_typeof(entries)='array') IS NOT TRUE)
   AND NOT EXISTS(SELECT FROM billed CROSS JOIN LATERAL jsonb_array_elements_text(receipts) k
     GROUP BY k::uuid HAVING k::uuid IS NULL OR count(*)>1)
   AND NOT EXISTS(SELECT FROM billed CROSS JOIN LATERAL jsonb_array_elements(entries) e
     GROUP BY (e->>'id')::uuid HAVING (e->>'id')::uuid IS NULL OR count(*)>1
       OR bool_or(jsonb_typeof(e->'present') IS DISTINCT FROM 'boolean'))
   AND NOT EXISTS(SELECT FROM totals FULL JOIN tours USING(tour)
     WHERE (f @> jsonb_build_object('buys',buys,'waiting',0,'unavailable',0,'originReview',0,
       'rake',rake,'service',service,'bot',jsonb_build_object('rake',bot_rake,'service',bot_service))
       AND jsonb_array_length(f#>'{bot,ids}')=n) IS NOT TRUE)
   AND metrics @> jsonb_build_object(
     'registered_players',jsonb_build_object('state','AVAILABLE','value',count(DISTINCT guest)),
     'attendance_players',jsonb_build_object('state','AVAILABLE','value',count(DISTINCT guest) FILTER(WHERE present)),
     'entries_count',jsonb_build_object('state','AVAILABLE','value',coalesce(sum(jsonb_array_length(entries)),0)),
     'rake_paid_vnd',jsonb_build_object('state','AVAILABLE','value',coalesce(sum(rake),0)),
     'service_fee_paid_vnd',jsonb_build_object('state','AVAILABLE','value',coalesce(sum(service),0)));
 RETURN coalesce(summary,review);
EXCEPTION WHEN data_exception THEN RETURN review;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_tour_cohort(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_tour_cohort;
REVOKE ALL ON FUNCTION public.assistant_claim_before_tour_cohort(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; cohort jsonb;
BEGIN
 job:=public.assistant_claim_before_tour_cohort(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT CASE WHEN d.digest_v2 @> jsonb_build_object('schema_version',2,'club_id',p_club,
     'snapshot_version',d.revision,'artifact_id',d.operating_sources->'artifact',
     'content_payload',jsonb_build_object('business_date',d.business_day,'effective_timezone',d.report->'timezone'))
   AND d.operating_sources->>'artifact' IS NOT NULL
   AND d.report->'crmSource' @> jsonb_build_object('club',p_club,'day',d.business_day,'revision',d.revision)
   AND d.report#>>'{crmSource,readAt}'=d.digest_v2->>'source_as_of'
   AND d.report->>'start'=d.digest_v2#>>'{content_payload,window_start_utc}'
   AND d.report->>'endExclusive'=d.digest_v2#>>'{content_payload,window_end_utc}'
   THEN public.assistant_owner_tour_cohort(d.operating_sources,d.digest_v2#>'{content_payload,metrics}')
   ELSE '{"review":true}'::jsonb END INTO cohort
 FROM public.assistant_owner_support_days d
 JOIN public.clubs c ON c.id=d.club_id AND c.status='approved'
 JOIN public.assistant_daily_optins o ON o.club_id=c.id AND o.owner_id=c.owner_id AND o.digest_v2_enabled
 WHERE d.club_id=p_club AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer
   AND d.digest_v2 IS NOT NULL;
 IF cohort IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('tourCohort',cohort);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
