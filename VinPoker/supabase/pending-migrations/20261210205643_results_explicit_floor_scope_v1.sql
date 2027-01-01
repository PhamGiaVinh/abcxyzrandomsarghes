-- CLI scaffold20261210205643. Pending ONLY after296/424/425 and the Floor reader patch.
-- Keep every implicit caller and the legacy finalizer unchanged. The explicit
-- intent API alone may dispatch Floor to a private, source-pinned algorithm copy.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE original text; api text; helper text; metadata jsonb; implicit_before jsonb;
 legacy oid:='public.finalize_tournament_results(uuid)'::regprocedure;
 endpoint oid:='public.finalize_tournament_results_v1(jsonb)'::regprocedure;
 auth_anchor text:=$a$IF NOT (public.is_club_cashier(v_caller, v_club) OR public.is_club_admin(v_caller, v_club)
       OR public.is_club_owner(v_caller, v_club) OR public.has_role(v_caller, 'super_admin'::app_role)) THEN$a$;
 call_anchor text:='finalized:=public.finalize_tournament_results(tour);';
 dispatch text:=$d$IF public.is_club_floor(actor,club) THEN
  finalized:=floor_private.finalize_tournament_results_floor_v1(tour);
 ELSE
  finalized:=public.finalize_tournament_results(tour);
 END IF;$d$;
 runtime_guard text:=$g$
 IF md5(replace(pg_catalog.pg_get_functiondef('public.finalize_tournament_results(uuid)'::regprocedure),chr(13),''))<>'76f8ef3abc3aa2e5c506c5eb283dc90c'
 THEN RAISE EXCEPTION 'floor_results_algorithm_drift';END IF;
$g$;
 item record;
BEGIN
 auth_anchor:=replace(auth_anchor,chr(13),'');
 dispatch:=replace(dispatch,chr(13),'');runtime_guard:=replace(runtime_guard,chr(13),'');
 original:=replace(pg_get_functiondef(legacy),chr(13),'');
 api:=replace(pg_get_functiondef(endpoint),chr(13),'');
 IF current_user<>'postgres' OR md5(original)<>'76f8ef3abc3aa2e5c506c5eb283dc90c'
 OR md5(api)<>'2ee954e28fd893f0595c997e5cd82041'
 OR md5(replace(pg_get_functiondef('public.is_club_floor(uuid,uuid)'::regprocedure),chr(13),''))<>'28967d0f86ef7c2ed5c583884a67214c'
 OR md5(replace(pg_get_functiondef('public.get_tournament_ranking_review_v1(uuid)'::regprocedure),chr(13),''))<>'22ab9eea1a8480bbdf3489a509b682e4'
 OR to_regprocedure('floor_private.finalize_tournament_results_floor_v1(uuid)') IS NOT NULL
 OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261210205643')
 OR array_length(string_to_array(original,auth_anchor),1)<>2
 OR array_length(string_to_array(original,E'\nBEGIN\n'),1)<>2
 OR array_length(string_to_array(api,call_anchor),1)<>2
 THEN RAISE EXCEPTION 'explicit_floor_results_dependency_drift';END IF;
 FOR item IN SELECT * FROM (VALUES
  (legacy,ARRAY['postgres']::text[]),
  (endpoint,ARRAY['authenticated','postgres']::text[])
 )v(target,roles) LOOP
  IF (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid=item.target)
  OR (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
   FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE p.oid=item.target AND a.privilege_type='EXECUTE') IS DISTINCT FROM item.roles
  OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE p.oid=item.target AND (a.is_grantable OR a.grantor<>p.proowner))
  THEN RAISE EXCEPTION 'explicit_floor_results_acl_drift';END IF;
 END LOOP;
 IF (SELECT proowner<>'postgres'::regrole FROM pg_proc WHERE oid='public.is_club_floor(uuid,uuid)'::regprocedure)
 OR (SELECT count(*) FROM pg_proc WHERE prosrc LIKE '%finalize_tournament_results(%' AND oid<>legacy)<>4
 OR EXISTS(SELECT 1 FROM pg_proc WHERE prosrc LIKE '%finalize_tournament_results(%' AND oid<>legacy
  AND (oid NOT IN(endpoint,'public.auto_finalize_on_last_bust()'::regprocedure,
   'public.apply_payout_run(uuid,jsonb,bigint,integer,bigint,jsonb,text,text)'::regprocedure,
   'floor_private.felt_finalize_official_results_at_close_v1()'::regprocedure)
   OR proowner<>'postgres'::regrole OR NOT prosecdef))
 THEN RAISE EXCEPTION 'explicit_floor_results_caller_drift';END IF;
 SELECT jsonb_object_agg(p.oid::text,to_jsonb(p)) INTO implicit_before FROM pg_proc p
 WHERE p.oid IN(legacy,'public.auto_finalize_on_last_bust()'::regprocedure,
  'public.apply_payout_run(uuid,jsonb,bigint,integer,bigint,jsonb,text,text)'::regprocedure,
  'floor_private.felt_finalize_official_results_at_close_v1()'::regprocedure);
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
 INTO metadata FROM pg_proc WHERE oid=endpoint;
 helper:=replace(original,'CREATE OR REPLACE FUNCTION public.finalize_tournament_results(',
  'CREATE OR REPLACE FUNCTION floor_private.finalize_tournament_results_floor_v1(');
 helper:=replace(helper,auth_anchor,'IF NOT public.is_club_floor(v_caller, v_club) THEN');
 helper:=replace(helper,E'\nBEGIN\n',E'\nBEGIN\n'||runtime_guard);
 EXECUTE helper;
 REVOKE ALL ON FUNCTION floor_private.finalize_tournament_results_floor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
 IF (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
  FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid='floor_private.finalize_tournament_results_floor_v1(uuid)'::regprocedure AND a.privilege_type='EXECUTE')
  IS DISTINCT FROM ARRAY['postgres']::text[]
 THEN RAISE EXCEPTION 'explicit_floor_results_helper_acl';END IF;
 EXECUTE replace(api,call_anchor,dispatch);
 IF (SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
  FROM pg_proc WHERE oid=endpoint) IS DISTINCT FROM metadata
 OR replace(pg_get_functiondef(endpoint),chr(13),'') IS DISTINCT FROM replace(api,call_anchor,dispatch)
 OR (SELECT jsonb_object_agg(p.oid::text,to_jsonb(p)) FROM pg_proc p WHERE p.oid IN(legacy,
  'public.auto_finalize_on_last_bust()'::regprocedure,
  'public.apply_payout_run(uuid,jsonb,bigint,integer,bigint,jsonb,text,text)'::regprocedure,
  'floor_private.felt_finalize_official_results_at_close_v1()'::regprocedure)) IS DISTINCT FROM implicit_before
 THEN RAISE EXCEPTION 'explicit_floor_results_postcheck';END IF;
END $patch$;
COMMIT;
