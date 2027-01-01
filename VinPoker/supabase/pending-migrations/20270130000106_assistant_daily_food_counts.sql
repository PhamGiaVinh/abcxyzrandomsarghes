-- Drain private digest workers before switching the claim. No order IDs or prices in this aggregate.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_daily_food_counts;
REVOKE ALL ON FUNCTION public.assistant_claim_before_daily_food_counts(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb;
BEGIN
 job:=public.assistant_claim_before_daily_food_counts(p_club,p_bot);
 -- 071 already checks Owner opt-in, V2, ledger, CRM, window and matched margins.
 IF job IS NULL OR NOT (job ? 'foodMargins') THEN RETURN job; END IF;
 SELECT (SELECT jsonb_build_object('total',count(*),
   'comp',count(*) FILTER(WHERE item->>'kind'='comp'),
   'below',count(*) FILTER(WHERE item->>'kind'='below'))
   FROM jsonb_array_elements(d.report#>'{foodSupport,rows}') item)
 INTO counts FROM public.assistant_owner_support_days d
 WHERE d.club_id=p_club AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer
   AND d.report ? 'foodSupport'
   AND d.report->'foodSupport'=public.assistant_food_support(d.report,d.operating_sources);
 IF counts IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('foodSupportCounts',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
