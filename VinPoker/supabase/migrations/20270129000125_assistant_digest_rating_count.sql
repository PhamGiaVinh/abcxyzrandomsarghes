-- Rollback by restoring assistant_owner_claim from 124. No snapshot changes.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb; amounts jsonb; ratings jsonb; samples bigint; score numeric;
BEGIN
 job:=public.assistant_claim_before_bundles(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{bundles,counts}',public.assistant_digest_model_costs(report->'modelCosts'),report#>'{feedback,ratings}'
 INTO STRICT counts,amounts,ratings FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF counts IS NOT NULL THEN job:=job||jsonb_build_object('bundles',counts); END IF;
 IF amounts IS NOT NULL THEN job:=job||jsonb_build_object('modelCosts',amounts); END IF;
 IF jsonb_typeof(ratings)='object' THEN
   SELECT count(*),round(avg(CASE WHEN value IN ('1','2','3','4','5') THEN value::numeric END),2)
   INTO samples,score FROM jsonb_each_text(ratings);
   IF samples=(SELECT count(*) FROM jsonb_each(ratings) WHERE jsonb_typeof(value)='number' AND value::text IN ('1','2','3','4','5'))
      AND (job->'csat') IS NOT DISTINCT FROM coalesce(to_jsonb(score),'null'::jsonb)
   THEN job:=job||jsonb_build_object('ratingCount',samples); END IF;
 END IF;
 RETURN job;
END $$;
COMMIT;
