-- After 143 and 150. Rollback with delivery paused: drop the wrapper,
-- restore the previous name and service_role grant. Keep all receipts.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_followup;
REVOKE ALL ON FUNCTION public.assistant_claim_before_followup(uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; history jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_before_followup(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 -- Never substitute a corrected revision or re-read mutable response rows.
 SELECT s.report->'privateFollowup' INTO history
 FROM public.assistant_owner_deliveries d
 JOIN public.assistant_owner_support_days s USING(club_id,business_day,revision)
 WHERE d.attempt=(job->>'attempt')::uuid AND d.club_id=p_club AND d.bot=p_bot
   AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer;
 IF jsonb_typeof(history) IS DISTINCT FROM 'array' THEN RETURN job; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'day',c->>'day','complete',c->'complete',
   'accounts',jsonb_array_length(c->'accounts'),
   'responded',jsonb_array_length(c->'responded')
 ) ORDER BY pos),'[]') INTO totals
 FROM jsonb_array_elements(history) WITH ORDINALITY AS cohorts(c,pos);
 RETURN job||jsonb_build_object('privateFollowup',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
