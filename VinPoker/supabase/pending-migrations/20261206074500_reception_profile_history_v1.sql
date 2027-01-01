-- Pending V03 read contract; apply only after the qualified profile audit source.
-- Recovery: revoke this exact RPC; preserve member records and audit history.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR to_regclass('public.member_profile_change_requests') IS NULL
  OR to_regprocedure('public._club_customer_actor_v1(uuid)') IS NULL
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.member_profile_change_requests'::regclass
   AND tgname='member_profile_history_immutable' AND tgenabled='O' AND NOT tgisinternal)
 THEN RAISE EXCEPTION 'reception_profile_history_preflight_mismatch';END IF;
END $$;
CREATE FUNCTION public.list_reception_profile_history_v1(
 p_club_id uuid,p_member_id uuid,p_before_created_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);records jsonb;more boolean;next_page jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.club_members m WHERE m.id=p_member_id AND m.club_id=p_club_id)
 THEN RAISE EXCEPTION 'reception_member_not_found' USING ERRCODE='PT404';END IF;
 IF (p_before_created_at IS NULL) IS DISTINCT FROM (p_before_id IS NULL)
  OR (p_before_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.member_profile_change_requests r
   WHERE r.id=p_before_id AND r.created_at=p_before_created_at AND r.club_id=p_club_id AND r.member_id=p_member_id))
 THEN RAISE EXCEPTION 'reception_history_cursor_invalid' USING ERRCODE='22023';END IF;
 WITH page AS MATERIALIZED (
  SELECT r.id,r.created_at,r.receipt FROM public.member_profile_change_requests r
  WHERE r.club_id=p_club_id AND r.member_id=p_member_id
   AND (p_before_id IS NULL OR (r.created_at,r.id)<(p_before_created_at,p_before_id))
  ORDER BY r.created_at DESC,r.id DESC LIMIT 31
 ), shown AS (SELECT * FROM page ORDER BY created_at DESC,id DESC LIMIT 30)
 SELECT coalesce((SELECT jsonb_agg(s.receipt||jsonb_build_object('created_at',s.created_at) ORDER BY s.created_at DESC,s.id DESC) FROM shown s),'[]'::jsonb),
  (SELECT count(*)>30 FROM page),
  (SELECT jsonb_build_object('id',s.id,'created_at',s.created_at) FROM shown s ORDER BY s.created_at,s.id LIMIT 1)
 INTO records,more,next_page;
 PERFORM public._club_customer_actor_v1(p_club_id);
 RETURN jsonb_build_object('club_id',p_club_id,'member_id',p_member_id,'events',records,'has_more',more,
  'next_cursor',CASE WHEN more THEN next_page ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.list_reception_profile_history_v1(uuid,uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_reception_profile_history_v1(uuid,uuid,timestamptz,uuid) TO authenticated;
COMMIT;
