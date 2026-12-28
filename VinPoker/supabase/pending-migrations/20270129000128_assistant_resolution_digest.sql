-- Rollback: drop the new claim, rename assistant_claim_before_resolution to
-- assistant_owner_claim and grant it to service_role again. Keep receipts.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_resolution;
REVOKE ALL ON FUNCTION public.assistant_claim_before_resolution(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; cases jsonb; resolved jsonb; invites jsonb; verified bigint;
BEGIN
 job:=public.assistant_claim_before_resolution(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'verifiedCases',report#>'{feedback,resolved}',report->'invitations'
 INTO STRICT cases,resolved,invites FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 -- Feedback received today can concern older answers. Never divide it by today's invitations.
 IF jsonb_typeof(cases)='object' AND jsonb_typeof(resolved)='array' THEN
   SELECT count(*) INTO verified FROM jsonb_each_text(cases);
   IF verified=(SELECT count(DISTINCT value) FROM jsonb_each_text(cases) WHERE resolved ? value)
   THEN job:=job||jsonb_build_object('verifiedCases',verified); END IF;
 END IF;
 IF jsonb_typeof(invites->'sent')='array' AND jsonb_typeof(invites->'confirmed')='array'
 AND jsonb_typeof(invites->'unresolved')='array' AND jsonb_typeof(invites->'unknown')='array' THEN
   job:=job||jsonb_build_object('invitationCounts',jsonb_build_object(
     'sent',jsonb_array_length(invites->'sent'),'confirmed',jsonb_array_length(invites->'confirmed'),
     'unresolved',jsonb_array_length(invites->'unresolved'),'unknown',jsonb_array_length(invites->'unknown')));
 END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
