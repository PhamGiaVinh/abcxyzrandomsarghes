-- Preserve immutable revisions. For rollback stop dispatch, remove the capture
-- trigger and restore the previous claim entry point and its service grant.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_relinks() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE matched jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(c.id ORDER BY c.id),'[]'::jsonb) INTO matched
 FROM jsonb_array_elements_text(NEW.report#>'{sources,closed}') s(id)
 JOIN public.assistant_support_cases c ON c.id=s.id::uuid AND c.club_id=NEW.club_id
 WHERE c.closed_for_relink AND c.closed_at>=(NEW.report->>'start')::timestamptz
 AND c.closed_at<(NEW.report->>'endExclusive')::timestamptz;
 NEW.report:=NEW.report||jsonb_build_object('closedForRelink',matched);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_relinks() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_relinks BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_relinks();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_with_food;
REVOKE ALL ON FUNCTION public.assistant_claim_with_food(uuid,bigint) FROM service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; matched jsonb;
BEGIN
 job:=public.assistant_claim_with_food(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'closedForRelink' INTO STRICT matched FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF matched IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('closedForRelink',jsonb_array_length(matched));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
