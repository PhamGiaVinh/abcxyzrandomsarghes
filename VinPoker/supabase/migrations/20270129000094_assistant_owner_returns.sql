-- Rollback: drop the outer claim, restore the previous name and service_role grant.
-- Keep delivery attempts and immutable reports intact.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_returns;
REVOKE ALL ON FUNCTION public.assistant_claim_before_returns(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; cohorts jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_before_returns(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'returns' INTO STRICT cohorts FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF cohorts IS NULL THEN RETURN job; END IF;
 SELECT jsonb_object_agg(h,jsonb_build_object(
   'eligible',jsonb_array_length(cohorts->h),
   'returned',(SELECT count(*) FROM jsonb_array_elements(cohorts->h) v WHERE v->>'repeat' IS NOT NULL)
 )) INTO totals FROM unnest(ARRAY['7','30','90']) h;
 RETURN job||jsonb_build_object('returns',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
