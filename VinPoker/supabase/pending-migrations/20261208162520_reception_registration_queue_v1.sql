-- CLI scaffold20261208162520. Pending CRITICAL read API after current Reception12 + V04 funding.
-- Owner rule: unpaid/part-paid waiting; recorded payment/commit registered.
-- No membership/card/permission-enrollment, money, quota, seat or notification writes.
-- Controlled apply excludes concurrent source/permission DDL. No timestamp replay.
BEGIN;SET LOCAL search_path=public,pg_temp;SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='30s';
DO $parents$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'arguments',pg_get_function_arguments(p.oid),'result',pg_get_function_result(p.oid),'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('role',CASE WHEN e.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(e.grantee)END,'grantor',pg_get_userbyid(e.grantor),'privilege',e.privilege_type,'grantable',e.is_grantable)ORDER BY e.grantee,e.grantor,e.privilege_type,e.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))e))ORDER BY p.oid::regprocedure::text COLLATE "C")INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public._club_customer_actor_v1(uuid)'),to_regprocedure('public._customer_session_actor_v1()'),to_regprocedure('public.lookup_reception_members_v1(uuid,text)'),to_regprocedure('public.cashier_paid_registration_guard_v1()'),to_regprocedure('private.v04_allocate_funding_v1(uuid,uuid)'));
 IF current_user<>'postgres' OR actual IS DISTINCT FROM $expected$[{"acl":[{"role":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=pg_catalog, public"],"result":"uuid","definer":false,"identity":"_club_customer_actor_v1(uuid)","arguments":"p_club_id uuid","source_md5":"4eb14deed2e78793f76bf0fff7c80832","volatility":"v"},{"acl":[{"role":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=pg_catalog, public"],"result":"uuid","definer":false,"identity":"_customer_session_actor_v1()","arguments":"","source_md5":"a0722e6894b6dfd081dae26d2bb72635","volatility":"v"},{"acl":[{"role":"PUBLIC","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"role":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"role":"anon","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"role":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"role":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=public, pg_temp"],"result":"trigger","definer":true,"identity":"cashier_paid_registration_guard_v1()","arguments":"","source_md5":"710592236e8138dfda92528af7168738","volatility":"v"},{"acl":[{"role":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"role":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=pg_catalog, public"],"result":"jsonb","definer":true,"identity":"lookup_reception_members_v1(uuid,text)","arguments":"p_club_id uuid, p_term text","source_md5":"a4bbbafdb32301a8a212d52bc71d0885","volatility":"v"},{"acl":[{"role":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\""],"result":"void","definer":false,"identity":"private.v04_allocate_funding_v1(uuid,uuid)","arguments":"p_intent_id uuid, p_actor_id uuid","source_md5":"0ea94fdd6a87e1e2d9ca3c309df5bed2","volatility":"v"}]$expected$::jsonb THEN RAISE EXCEPTION 'reception_registration_queue_parent_catalog_drift';END IF;
 IF to_regprocedure('public.lookup_reception_registrations_v1(uuid,text)')IS NOT NULL THEN RAISE EXCEPTION 'reception_registration_queue_namespace_collision';END IF;
 IF to_regclass('private.v04_intents_v1')IS NULL OR to_regclass('private.v04_quote_acceptance_v1')IS NULL OR to_regclass('private.v04_commits_v1')IS NULL THEN RAISE EXCEPTION 'reception_registration_queue_funding_dependencies_missing';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid='public.club_members'::regclass AND i.indisunique AND i.indisvalid AND i.indnkeyatts=2 AND pg_get_indexdef(i.indexrelid,1,true)='club_id' AND pg_get_indexdef(i.indexrelid,2,true)='player_user_id' AND (i.indpred IS NULL OR pg_get_expr(i.indpred,i.indrelid)='(player_user_id IS NOT NULL)'))THEN RAISE EXCEPTION 'reception_registration_queue_member_identity_index_drift';END IF;
END $parents$;
-- New lookup only: waiting requests and recorded registrations are distinct.
CREATE FUNCTION public.lookup_reception_registrations_v1(p_club_id uuid,p_term text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $function$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);pattern text;result jsonb;more boolean;
BEGIN
 IF NOT has_function_privilege('authenticated','public.lookup_reception_members_v1(uuid,text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.lookup_reception_registrations_v1(uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'reception_registration_lookup_disabled' USING ERRCODE='42501';END IF;
 IF p_term IS NULL OR length(btrim(p_term)) NOT BETWEEN 2 AND 128
 THEN RAISE EXCEPTION 'reception_registration_search_invalid' USING ERRCODE='22023';END IF;
 pattern:='%'||replace(replace(replace(btrim(p_term),'\','\\'),'%','\%'),'_','\_')||'%';
 WITH sources AS MATERIALIZED(
  -- An intent, including a partial deposit, is not a registration commit.
  SELECT 'v04_intent'::text source_kind,i.id source_id,i.id intent_id,NULL::uuid registration_id,
   i.club_id,i.tournament_id,i.player_id,i.reference_code,i.created_at registered_at,
   t.name tournament_name,t.start_time tournament_start,i.status source_status,'waiting'::text stage,
   EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id
    AND a.player_id=i.player_id AND a.quote_hash=i.quote_hash)accepted
  FROM private.v04_intents_v1 i JOIN public.tournaments t ON t.id=i.tournament_id AND t.club_id=i.club_id
  WHERE i.club_id=p_club_id AND i.status IN('open','funding','needs_review')
   AND NOT EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.intent_id=i.id)
  UNION ALL
  SELECT 'registration',r.id,c.intent_id,r.id,t.club_id,r.tournament_id,r.player_id,r.reference_code,
   coalesce(i.created_at,r.committed_at),t.name,t.start_time,r.status,
   -- Preserve the established paid-pending/confirmed server contract. V04's
   -- immutable commit is authoritative even before Floor confirms the seat.
   CASE WHEN c.intent_id IS NOT NULL OR r.cashier_paid_at IS NOT NULL OR r.status='confirmed'
    THEN 'registered' ELSE 'waiting' END,NULL::boolean
  FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
  LEFT JOIN private.v04_commits_v1 c ON c.registration_id=r.id
  LEFT JOIN private.v04_intents_v1 i ON i.id=c.intent_id AND i.club_id=t.club_id
   AND i.tournament_id=r.tournament_id AND i.player_id=r.player_id
  WHERE t.club_id=p_club_id AND(r.club_id IS NULL OR r.club_id=t.club_id)
   AND r.status IN('pending','confirmed')
 ), matched AS MATERIALIZED(
  SELECT s.*,coalesce(nullif(btrim(m.full_name),''),nullif(btrim(p.display_name),''))player_name,
   m.id member_id,m.member_card_id
  FROM sources s LEFT JOIN public.profiles p ON p.user_id=s.player_id
  LEFT JOIN public.club_members m ON m.club_id=s.club_id AND m.player_user_id=s.player_id
  WHERE s.reference_code ILIKE pattern ESCAPE '\' OR s.source_id::text=btrim(p_term)
   OR m.member_card_id ILIKE pattern ESCAPE '\' OR m.full_name ILIKE pattern ESCAPE '\'
   OR p.display_name ILIKE pattern ESCAPE '\' OR p.phone ILIKE pattern ESCAPE '\'
  ORDER BY s.registered_at DESC NULLS LAST,s.source_kind,s.source_id LIMIT 31
 ), shown AS(SELECT * FROM matched ORDER BY registered_at DESC NULLS LAST,source_kind,source_id LIMIT 30)
 SELECT coalesce((SELECT jsonb_agg(to_jsonb(x)ORDER BY registered_at DESC NULLS LAST,source_kind,source_id)FROM shown x),'[]'::jsonb),
  (SELECT count(*)>30 FROM matched)INTO result,more;
 IF NOT has_function_privilege('authenticated','public.lookup_reception_members_v1(uuid,text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.lookup_reception_registrations_v1(uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'reception_registration_lookup_disabled' USING ERRCODE='42501';END IF;
 IF public._club_customer_actor_v1(p_club_id) IS DISTINCT FROM actor
 THEN RAISE EXCEPTION 'reception_registration_actor_changed' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('club_id',p_club_id,'rows',result,'has_more',more);
END $function$;
REVOKE ALL ON FUNCTION public.lookup_reception_registrations_v1(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.lookup_reception_registrations_v1(uuid,text) TO authenticated;

DO $postimage$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.lookup_reception_registrations_v1(uuid,text)')AND md5(prosrc)='895e827e981ae611396c0e6d7d18a3e6'AND proowner='postgres'::regrole AND prosecdef AND provolatile='v'AND prokind='f'AND prorettype='jsonb'::regtype AND proconfig=ARRAY['search_path=""']::text[])OR NOT has_function_privilege('authenticated','public.lookup_reception_registrations_v1(uuid,text)','EXECUTE')OR has_function_privilege('anon','public.lookup_reception_registrations_v1(uuid,text)','EXECUTE')OR has_function_privilege('service_role','public.lookup_reception_registrations_v1(uuid,text)','EXECUTE')THEN RAISE EXCEPTION 'reception_registration_queue_postimage_drift';END IF;
END $postimage$;
COMMIT;
