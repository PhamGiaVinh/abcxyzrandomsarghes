-- CRITICAL recovery preparation, not remotely executed. Preserve memberships,
-- assignment receipts, card receipts and notes. Restore only the pinned actor.
BEGIN;
DO $$ BEGIN
 IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=to_regprocedure('public._member_card_issuance_actor_v1(uuid)')) IS DISTINCT FROM '3d59c4cc1c6bc9e3a1aedf8a7959a572'
 THEN RAISE EXCEPTION 'reception_rollback_actor_drift';END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_club_reception_staff_v1(uuid,uuid,uuid,boolean,integer),public.get_reception_staff_request_v1(uuid,uuid),public.list_club_reception_staff_v1(uuid),public.reception_club_scope_v1(),public.lookup_reception_members_v1(uuid,text) FROM authenticated;
CREATE OR REPLACE FUNCTION public._member_card_issuance_actor_v1(p_club_id uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE
  v_actor uuid:=auth.uid();
  v_claims jsonb:=auth.jwt();
  v_session text:=v_claims->>'session_id';
BEGIN
  IF v_actor IS NULL OR v_claims->>'sub' IS DISTINCT FROM v_actor::text
    OR v_claims->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(v_claims->>'is_anonymous','false')<>'false'
    OR v_session IS NULL OR v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR jsonb_typeof(v_claims->'exp') IS DISTINCT FROM 'number'
  THEN RAISE EXCEPTION 'card_session_invalid' USING ERRCODE='42501'; END IF;
  IF (v_claims->>'exp')::numeric<=extract(epoch FROM clock_timestamp())
    OR NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
      WHERE s.id=v_session::uuid AND s.user_id=v_actor
        AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
        AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE
        AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()))
  THEN RAISE EXCEPTION 'card_session_invalid' USING ERRCODE='42501'; END IF;
  IF p_club_id IS NULL OR NOT (public.is_club_cashier(v_actor,p_club_id)
    OR public.has_role(v_actor,'super_admin'::public.app_role))
  THEN RAISE EXCEPTION 'card_club_forbidden' USING ERRCODE='42501'; END IF;
  RETURN v_actor;
END;
$$;
REVOKE ALL ON FUNCTION public._member_card_issuance_actor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
