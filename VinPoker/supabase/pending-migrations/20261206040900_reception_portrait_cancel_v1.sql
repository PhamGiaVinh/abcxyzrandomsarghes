-- Pending only. Requires portrait1736, reception050000, sessions021814, receipt031434.
-- CLI timestamp precedes reception050000: qualify final release order, do not replay.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF current_user<>'postgres'
  OR NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.reception_portrait_receipt_v1(uuid,uuid,uuid)','EXECUTE')
  OR to_regprocedure('public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid)') IS NOT NULL
  OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='floor_private.club_member_portrait_versions'::regclass AND attname='cancelled_at' AND NOT attisdropped)
  OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='floor_private.club_member_portrait_versions'::regclass AND conname='club_member_portrait_cancellation_state_v1')
  OR (SELECT count(*) FROM pg_proc p WHERE pg_get_userbyid(p.proowner)='postgres' AND (
   (p.oid=to_regprocedure('public._customer_session_actor_v1()') AND NOT p.prosecdef AND md5(p.prosrc)='a0722e6894b6dfd081dae26d2bb72635') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_staff(uuid,uuid)') AND NOT p.prosecdef AND md5(p.prosrc)='7e3c0faeaa93f34d7009a8722f8001ca') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_session_current_v1(uuid)') AND p.prosecdef AND md5(p.prosrc)='ab9167d7203d20a4c04350efe9401361') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_upload_allowed(text)') AND p.prosecdef AND md5(p.prosrc)='d873489ac483e92cdf22a937b0ffa3d1') OR
   (p.oid=to_regprocedure('floor_private.commit_club_portrait_object()') AND p.prosecdef AND md5(p.prosrc)='b444cc533fcdf00a887d557b044f834d') OR
   (p.oid=to_regprocedure('floor_private.club_player_portrait_intent(uuid,jsonb,text,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='35781158d98f24eb825e699f08ed1d9c') OR
   (p.oid=to_regprocedure('public.club_player_portrait_v1(jsonb,text,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='4b2fa1b6fbc01d8e76b0a8a895209b47') OR
   (p.oid=to_regprocedure('public.reception_portrait_receipt_v1(uuid,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='efeb2a5d6dfba15bbb175493a0604307')))<>8
  OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='storage.objects'::regclass AND tgname IN ('publish_club_portrait_jpeg','commit_club_portrait_object') AND tgenabled='O' AND tgfoid='floor_private.commit_club_portrait_object()'::regprocedure)<>2
 THEN RAISE EXCEPTION 'reception_portrait_cancel_preflight_mismatch';END IF;
END $$;

-- A typed server marker cannot be forged in legacy client capture_context JSON.
-- Preserve every existing record; published historical thumbnails remain untouched.
ALTER TABLE floor_private.club_member_portrait_versions ADD COLUMN cancelled_at timestamptz;
ALTER TABLE floor_private.club_member_portrait_versions ADD CONSTRAINT club_member_portrait_cancellation_state_v1
 CHECK(cancelled_at IS NULL OR (published_at IS NULL AND NOT is_current));

CREATE OR REPLACE FUNCTION public.reception_portrait_receipt_v1(p_club_id uuid,p_member_id uuid,p_upload_id uuid)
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
   'state',CASE WHEN v.published_at IS NOT NULL THEN 'published' WHEN v.cancelled_at IS NOT NULL THEN 'cancelled' ELSE 'prepared' END,
   'published_at',v.published_at,'cancelled_at',v.cancelled_at,'expires_at',v.created_at+interval '30 minutes',
   'is_current',v.is_current,'current_version',live.id,'replaces',v.replaces,
   'url',CASE WHEN v.published_at IS NOT NULL THEN floor_private.club_portrait_url(v.id) ELSE NULL END,
   'can_retry',v.published_at IS NULL AND v.cancelled_at IS NULL AND v.replaces IS NOT DISTINCT FROM live.id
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

CREATE FUNCTION public.cancel_reception_portrait_v1(p_club_id uuid,p_member_id uuid,p_upload_id uuid,p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();v floor_private.club_member_portrait_versions%ROWTYPE;r jsonb;metadata jsonb;
BEGIN
 IF p_club_id IS NULL OR p_member_id IS NULL OR p_upload_id IS NULL
 THEN RAISE EXCEPTION 'portrait_invalid_request' USING ERRCODE='22023';END IF;
 IF NOT has_function_privilege('authenticated','public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.reception_portrait_receipt_v1(uuid,uuid,uuid)','EXECUTE')
  OR NOT coalesce(floor_private.club_portrait_staff(p_club_id,actor),false)
 THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 -- Prepare, publish and cancel serialize on this same exact member row.
 PERFORM 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO v FROM floor_private.club_member_portrait_versions
  WHERE id=p_upload_id AND actor_id=actor AND club_id=p_club_id AND member_id=p_member_id FOR UPDATE;
 IF FOUND THEN
  IF v.actor_id<>actor OR v.club_id<>p_club_id OR v.member_id<>p_member_id OR v.replaces IS DISTINCT FROM p_expected
  THEN RAISE EXCEPTION 'portrait_upload_conflict' USING ERRCODE='42501';END IF;
  IF v.published_at IS NULL AND v.cancelled_at IS NULL THEN
   metadata:=CASE WHEN jsonb_typeof(v.capture_context->'_portrait_session_v1')='object'
    THEN v.capture_context->'_portrait_session_v1'
    ELSE jsonb_build_object('v',1,'id',auth.jwt()->>'session_id','actor',actor) END;
   UPDATE floor_private.club_member_portrait_versions SET cancelled_at=clock_timestamp(),
    capture_context=capture_context||jsonb_build_object('_portrait_session_v1',metadata||jsonb_build_object('consent',false))
    WHERE id=v.id;
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM floor_private.club_member_portrait_versions WHERE id=p_upload_id)
  THEN RAISE EXCEPTION 'portrait_upload_conflict' USING ERRCODE='42501';END IF;
  IF p_expected IS NOT NULL AND NOT EXISTS(SELECT 1 FROM floor_private.club_member_portrait_versions
   WHERE id=p_expected AND club_id=p_club_id AND member_id=p_member_id AND published_at IS NOT NULL)
  THEN RAISE EXCEPTION 'portrait_invalid_baseline' USING ERRCODE='22023';END IF;
  -- Tombstone the original nonce even if its delayed prepare has not arrived.
  INSERT INTO floor_private.club_member_portrait_versions(id,club_id,member_id,actor_id,replaces,capture_context,cancelled_at)
   VALUES(p_upload_id,p_club_id,p_member_id,actor,p_expected,
    jsonb_build_object('kind','member','club',p_club_id,'member',p_member_id,'expected_member',p_member_id,
     'allow_table_display',true,'_portrait_session_v1',jsonb_build_object('v',1,'id',auth.jwt()->>'session_id','actor',actor,'consent',false)),clock_timestamp());
 END IF;
 r:=public.reception_portrait_receipt_v1(p_club_id,p_member_id,p_upload_id);
 IF r IS NULL OR r->>'state' NOT IN ('published','cancelled')
 THEN RAISE EXCEPTION 'portrait_receipt_unavailable';END IF;
 IF actor IS DISTINCT FROM public._customer_session_actor_v1()
  OR NOT has_function_privilege('authenticated','public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.reception_portrait_receipt_v1(uuid,uuid,uuid)','EXECUTE')
  OR NOT coalesce(floor_private.club_portrait_staff(p_club_id,actor),false)
 THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.cancel_reception_portrait_v1(uuid,uuid,uuid,uuid) TO authenticated;
COMMIT;
