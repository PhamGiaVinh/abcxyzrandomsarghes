-- Pending only: exact club/member photo and profile fallback.
BEGIN;
DO $preflight$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.lookup_reception_members_v1(uuid,text)') AND md5(prosrc)='a34e1d4b2c5337ab2e8a3cb7276bee4e' AND proowner='postgres'::regrole AND prosecdef=true) THEN RAISE EXCEPTION 'lookup portrait prerequisite drift: public.lookup_reception_members_v1(uuid,text)';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public._club_customer_actor_v1(uuid)') AND md5(prosrc)='4eb14deed2e78793f76bf0fff7c80832' AND proowner='postgres'::regrole AND prosecdef=false) THEN RAISE EXCEPTION 'lookup portrait prerequisite drift: public._club_customer_actor_v1(uuid)';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public._customer_session_actor_v1()') AND md5(prosrc)='a0722e6894b6dfd081dae26d2bb72635' AND proowner='postgres'::regrole AND prosecdef=false) THEN RAISE EXCEPTION 'lookup portrait prerequisite drift: public._customer_session_actor_v1()';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('floor_private.club_portrait_url(uuid)') AND md5(prosrc)='ab7243c08a6d2ffb7e88c000ce830a34' AND proowner='postgres'::regrole AND prosecdef=false) THEN RAISE EXCEPTION 'lookup portrait prerequisite drift: floor_private.club_portrait_url(uuid)';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('floor_private.club_member_one_current_portrait') AND indisunique AND indisvalid AND indnkeyatts=2 AND pg_get_indexdef(indexrelid,1,true)='club_id' AND pg_get_indexdef(indexrelid,2,true)='member_id' AND pg_get_expr(indpred,indrelid)='is_current') THEN RAISE EXCEPTION 'current portrait index drift';END IF;
END $preflight$;
CREATE OR REPLACE FUNCTION public.lookup_reception_members_v1(p_club_id uuid,p_term text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);pattern text;result jsonb;more boolean;
BEGIN
 IF NOT has_function_privilege('authenticated','public.lookup_reception_members_v1(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'reception_lookup_disabled' USING ERRCODE='42501';END IF;
 IF p_term IS NULL OR length(btrim(p_term)) NOT BETWEEN 2 AND 128
 THEN RAISE EXCEPTION 'reception_search_invalid' USING ERRCODE='22023';END IF;
 pattern:='%'||replace(replace(replace(btrim(p_term),'\','\\'),'%','\%'),'_','\_')||'%';
 WITH hits AS MATERIALIZED (
  SELECT m.id,m.club_id,m.member_card_id,coalesce(m.full_name,p.display_name,'') AS full_name,
   m.phone,m.cccd,m.player_user_id,coalesce(floor_private.club_portrait_url(v.id),p.avatar_url) AS avatar_url
  FROM public.club_members m LEFT JOIN public.profiles p ON p.user_id=m.player_user_id
  LEFT JOIN floor_private.club_member_portrait_versions v ON v.club_id=m.club_id AND v.member_id=m.id AND v.is_current
  WHERE m.club_id=p_club_id AND (m.member_card_id ILIKE pattern ESCAPE '\' OR m.full_name ILIKE pattern ESCAPE '\'
   OR m.phone ILIKE pattern ESCAPE '\' OR m.cccd ILIKE pattern ESCAPE '\')
  ORDER BY coalesce(m.full_name,p.display_name,''),m.id LIMIT 31
 ), shown AS (SELECT * FROM hits ORDER BY full_name,id LIMIT 30)
 SELECT coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY full_name,id) FROM shown s),'[]'::jsonb),(SELECT count(*)>30 FROM hits) INTO result,more;
 IF NOT has_function_privilege('authenticated','public.lookup_reception_members_v1(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'reception_lookup_disabled' USING ERRCODE='42501';END IF;
 IF public._club_customer_actor_v1(p_club_id) IS DISTINCT FROM actor THEN RAISE EXCEPTION 'reception_actor_changed' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('club_id',p_club_id,'hits',result,'has_more',more);
END $$;
COMMIT;
