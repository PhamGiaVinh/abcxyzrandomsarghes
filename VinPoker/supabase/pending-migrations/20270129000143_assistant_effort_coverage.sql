-- After 130. Rollback: drop this wrapper, restore the prior name and
-- EXECUTE grant to service_role. Keep delivery evidence immutable.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_coverage;
REVOKE ALL ON FUNCTION public.assistant_claim_before_coverage(uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; evidence jsonb; snap jsonb; coverage jsonb;
BEGIN
 job:=public.assistant_claim_before_coverage(p_club,p_bot);
 IF job IS NULL OR job ? 'effort' THEN RETURN job; END IF;
 -- Count only rows frozen for this attempt. A later sample must not
 -- change what the morning message said was missing.
 SELECT e.evidence,s.report INTO evidence,snap
 FROM public.assistant_owner_deliveries d
 JOIN public.assistant_delivery_effort e USING(attempt)
 JOIN public.assistant_owner_support_days s USING(club_id,business_day,revision)
 WHERE d.attempt=(job->>'attempt')::uuid AND d.club_id=p_club AND d.bot=p_bot
   AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer
   AND e.evidence->>'club'=p_club::text AND e.evidence->>'day'=job->>'day'
   AND e.evidence->'revision'=job->'revision';
 IF NOT FOUND OR jsonb_typeof(snap->'verifiedCases') IS DISTINCT FROM 'object'
 OR jsonb_typeof(evidence->'cases') IS DISTINCT FROM 'array' THEN RETURN job; END IF;
 WITH expected AS (
   SELECT id FROM jsonb_array_elements_text(snap#>'{sources,closed}') s(id)
   WHERE NOT coalesce((snap->'closedForRelink') ? id,false)
   UNION ALL SELECT jsonb_object_keys(snap->'verifiedCases')
 ), measured AS (
   SELECT c->>'id' AS id,c->>'kind' AS kind,c->>'saved' AS saved
   FROM jsonb_array_elements(evidence->'cases') c
 )
 SELECT jsonb_build_object('cases',count(*),'measured',count(saved),
   'missingTime',count(*) FILTER(WHERE kind IS NULL),
   'missingSample',count(*) FILTER(WHERE kind IS NOT NULL AND saved IS NULL))
 INTO coverage FROM expected FULL JOIN measured USING(id)
 HAVING count(*)=count(expected.id) AND count(*)=count(DISTINCT measured.id)
   AND count(*)=(snap->>'closed')::int-coalesce(jsonb_array_length(snap->'closedForRelink'),0)
     +(SELECT count(*) FROM jsonb_object_keys(snap->'verifiedCases'))
   AND (count(*)=0 OR count(saved)<count(*));
 IF coverage IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('effortCoverage',coverage);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
