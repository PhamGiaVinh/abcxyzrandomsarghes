-- After 145. Rollback with inbox UI: drop both new RPCs, rename
-- assistant_inbox_before_revision and assistant_apply_case_action to their
-- original names and restore authenticated grants. Preserve every event.
BEGIN;
ALTER FUNCTION public.assistant_inbox(uuid) RENAME TO assistant_inbox_before_revision;
ALTER FUNCTION public.assistant_case_action(uuid,uuid,text) RENAME TO assistant_apply_case_action;
REVOKE ALL ON FUNCTION public.assistant_inbox_before_revision(uuid),
 public.assistant_apply_case_action(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Owners can return a ticket assigned to somebody else. The opaque revision
-- must also be present there, without exposing their messages or classification.
CREATE FUNCTION public.assistant_inbox(p_club uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(item||jsonb_build_object('actionRevision',coalesce(e.id::text,'0'))
   ORDER BY ord),'[]'::jsonb)
 FROM jsonb_array_elements(public.assistant_inbox_before_revision(p_club)) WITH ORDINALITY t(item,ord)
 LEFT JOIN LATERAL (
   SELECT id FROM public.assistant_case_events WHERE case_id=(item->>'id')::uuid
   ORDER BY id DESC LIMIT 1
 ) e ON true
$$;

CREATE FUNCTION public.assistant_case_action(p_club uuid,p_case uuid,p_action text,p_expected text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE revision text; current_state text;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 SELECT state INTO current_state FROM public.assistant_support_cases
 WHERE id=p_case AND club_id=p_club FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT id::text INTO revision FROM public.assistant_case_events
 WHERE case_id=p_case ORDER BY id DESC LIMIT 1;
 IF coalesce(revision,'0') IS DISTINCT FROM p_expected
 OR (current_state='assigned' AND revision IS NULL)
 THEN RAISE EXCEPTION 'refresh ticket' USING ERRCODE='P0001'; END IF;
 PERFORM public.assistant_apply_case_action(p_club,p_case,p_action);
END $$;
REVOKE ALL ON FUNCTION public.assistant_inbox(uuid),public.assistant_case_action(uuid,uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_inbox(uuid),public.assistant_case_action(uuid,uuid,text,text) TO authenticated;
COMMIT;
