-- Pending only. Requires portrait1736 + reception050000 + portrait sessions021814.
-- Generated timestamp precedes reception050000: qualify release order explicitly.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF current_user<>'postgres'
  OR to_regprocedure('public.reception_portrait_receipt_v1(uuid,uuid,uuid)') IS NOT NULL
  OR (SELECT count(*) FROM pg_proc p WHERE pg_get_userbyid(p.proowner)='postgres' AND (
   (p.oid=to_regprocedure('public._customer_session_actor_v1()') AND NOT p.prosecdef AND md5(p.prosrc)='a0722e6894b6dfd081dae26d2bb72635') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_staff(uuid,uuid)') AND NOT p.prosecdef AND md5(p.prosrc)='7e3c0faeaa93f34d7009a8722f8001ca') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_session_current_v1(uuid)') AND p.prosecdef AND md5(p.prosrc)='ab9167d7203d20a4c04350efe9401361') OR
   (p.oid=to_regprocedure('public.club_player_portrait_v1(jsonb,text,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='4b2fa1b6fbc01d8e76b0a8a895209b47')))<>4
 THEN RAISE EXCEPTION 'reception_portrait_receipt_preflight_mismatch';END IF;
END $$;

-- Read one caller-owned upload, including a published version replaced later.
-- Never return the private captured Auth session, other actors' uploads or a list.
CREATE FUNCTION public.reception_portrait_receipt_v1(p_club_id uuid,p_member_id uuid,p_upload_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();
 r jsonb;
BEGIN
 IF p_club_id IS NULL OR p_member_id IS NULL OR p_upload_id IS NULL
 THEN RAISE EXCEPTION 'portrait_invalid_request' USING ERRCODE='22023';END IF;
 IF NOT has_function_privilege('authenticated','public.reception_portrait_receipt_v1(uuid,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE')
  OR NOT coalesce(floor_private.club_portrait_staff(p_club_id,actor),false)
  OR NOT EXISTS(SELECT 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 SELECT jsonb_build_object('id',v.id,'club_id',v.club_id,'member_id',v.member_id,'actor_id',v.actor_id,
   'state',CASE WHEN v.published_at IS NOT NULL THEN 'published' ELSE 'prepared' END,
   'published_at',v.published_at,'expires_at',v.created_at+interval '30 minutes',
   'is_current',v.is_current,'current_version',live.id,'replaces',v.replaces,
   'url',CASE WHEN v.published_at IS NOT NULL THEN floor_private.club_portrait_url(v.id) ELSE NULL END,
   'can_retry',v.published_at IS NULL AND v.replaces IS NOT DISTINCT FROM live.id
     AND v.capture_context#>>'{_portrait_session_v1,id}'=auth.jwt()->>'session_id'
     AND floor_private.club_portrait_session_current_v1(v.id)) INTO r
 FROM floor_private.club_member_portrait_versions v
 LEFT JOIN floor_private.club_member_portrait_versions live
  ON live.club_id=v.club_id AND live.member_id=v.member_id AND live.is_current
 WHERE v.id=p_upload_id AND v.actor_id=actor AND v.club_id=p_club_id AND v.member_id=p_member_id;
 IF actor IS DISTINCT FROM public._customer_session_actor_v1()
  OR NOT has_function_privilege('authenticated','public.reception_portrait_receipt_v1(uuid,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE')
  OR NOT coalesce(floor_private.club_portrait_staff(p_club_id,actor),false)
  OR NOT EXISTS(SELECT 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.reception_portrait_receipt_v1(uuid,uuid,uuid) TO authenticated;
COMMIT;
