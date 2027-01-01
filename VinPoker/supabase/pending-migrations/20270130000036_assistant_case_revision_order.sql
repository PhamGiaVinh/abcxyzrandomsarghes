-- Keep the opaque wire token, but sort the numeric event column, not the
-- text output alias. A stale ticket must never be actionable across 99 -> 100.
BEGIN;
DO $$ BEGIN PERFORM 'public.assistant_case_action(uuid,uuid,text,text)'::regprocedure; END $$;
CREATE OR REPLACE FUNCTION public.assistant_case_action(p_club uuid,p_case uuid,p_action text,p_expected text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE revision text; current_state text;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 SELECT state INTO current_state FROM public.assistant_support_cases
 WHERE id=p_case AND club_id=p_club FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT e.id::text INTO revision FROM public.assistant_case_events e
 WHERE e.case_id=p_case ORDER BY e.id DESC LIMIT 1;
 IF coalesce(revision,'0') IS DISTINCT FROM p_expected
 OR (current_state='assigned' AND revision IS NULL)
 THEN RAISE EXCEPTION 'refresh ticket' USING ERRCODE='P0001'; END IF;
 PERFORM public.assistant_apply_case_action(p_club,p_case,p_action);
END $$;
REVOKE ALL ON FUNCTION public.assistant_case_action(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_case_action(uuid,uuid,text,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
