-- After 129. Rollback by restoring the function body from 128 under its
-- new name assistant_claim_before_queue, then drop assistant_invitation_counts.
-- No resends, edits to snapshots or change to the public claim endpoint.
BEGIN;
DO $$ BEGIN PERFORM 'public.assistant_claim_before_queue(uuid,bigint)'::regprocedure; END $$;

CREATE FUNCTION public.assistant_invitation_counts(i jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; counts jsonb:='{}'; n bigint; distinct_n bigint;
BEGIN
 FOREACH k IN ARRAY ARRAY['sent','unknown','confirmed','unresolved','rated'] LOOP
   IF k='rated' AND NOT i ? k THEN CONTINUE; END IF;
   IF jsonb_typeof(i->k) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
   SELECT count(*),count(DISTINCT value) FILTER (
     WHERE value ~ '^[1-9][0-9]{0,15}:[0-9]{1,16}$'
   ) INTO n,distinct_n FROM jsonb_array_elements_text(i->k);
   IF n<>distinct_n THEN RETURN NULL; END IF;
   counts:=counts||jsonb_build_object(k,n);
 END LOOP;
 IF EXISTS(SELECT FROM jsonb_array_elements_text(i->'unknown') WHERE (i->'sent') ? value)
 OR EXISTS(SELECT FROM jsonb_array_elements_text(i->'confirmed') WHERE (i->'unresolved') ? value)
 OR NOT (i->'sent') @> (i->'confirmed')
 OR NOT (i->'sent') @> (i->'unresolved')
 OR (i ? 'rated' AND NOT (i->'sent') @> (i->'rated'))
 THEN RETURN NULL; END IF;
 RETURN counts;
END $$;
REVOKE ALL ON FUNCTION public.assistant_invitation_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_claim_before_queue(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; cases jsonb; resolved jsonb; counts jsonb; verified bigint;
BEGIN
 job:=public.assistant_claim_before_resolution(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'verifiedCases',report#>'{feedback,resolved}',public.assistant_invitation_counts(report->'invitations')
 INTO STRICT cases,resolved,counts FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(cases)='object' AND jsonb_typeof(resolved)='array' THEN
   SELECT count(*) INTO verified FROM jsonb_each_text(cases);
   IF verified=(SELECT count(DISTINCT value) FROM jsonb_each_text(cases) WHERE resolved ? value)
   THEN job:=job||jsonb_build_object('verifiedCases',verified); END IF;
 END IF;
 IF counts IS NOT NULL THEN job:=job||jsonb_build_object('invitationCounts',counts); END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_claim_before_queue(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
