-- Forward hold for the exact explicit Floor dispatch. Keep all reviews,
-- results, receipts, payments and the original server-only finalizer intact.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $hold$
DECLARE target oid:='public.finalize_tournament_results_v1(jsonb)'::regprocedure;
 helper oid:='floor_private.finalize_tournament_results_floor_v1(uuid)'::regprocedure;
 definition text; metadata jsonb;
 dispatch text:=$d$IF public.is_club_floor(actor,club) THEN
  finalized:=floor_private.finalize_tournament_results_floor_v1(tour);
 ELSE
  finalized:=public.finalize_tournament_results(tour);
 END IF;$d$;
BEGIN
 dispatch:=replace(dispatch,chr(13),'');
 definition:=replace(pg_get_functiondef(target),chr(13),'');
 IF current_user<>'postgres' OR md5(definition)<>'4d4e3f1e8e9f2eeb62942c77fb592d14'
 OR md5(replace(pg_get_functiondef(helper),chr(13),''))<>'e78f430e8cf34dc725d8eafce970cbd8'
 OR md5(replace(pg_get_functiondef('public.finalize_tournament_results(uuid)'::regprocedure),chr(13),''))<>'76f8ef3abc3aa2e5c506c5eb283dc90c'
 OR (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid=target)
 OR (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid=helper)
 OR (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid='public.finalize_tournament_results(uuid)'::regprocedure)
 OR array_length(string_to_array(definition,dispatch),1)<>2
 OR (SELECT count(*) FROM pg_proc WHERE prosrc LIKE '%finalize_tournament_results_floor_v1(%')<>1
 THEN RAISE EXCEPTION 'explicit_floor_results_hold_drift';END IF;
 IF (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
  FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid=helper AND a.privilege_type='EXECUTE') IS DISTINCT FROM ARRAY['postgres']::text[]
 OR (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
  FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid=target AND a.privilege_type='EXECUTE') IS DISTINCT FROM ARRAY['authenticated','postgres']::text[]
 OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
  WHERE p.oid IN(target,helper) AND (a.is_grantable OR a.grantor<>p.proowner))
 THEN RAISE EXCEPTION 'explicit_floor_results_hold_acl_drift';END IF;
 SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
 INTO metadata FROM pg_proc WHERE oid=target;
 EXECUTE replace(definition,dispatch,'finalized:=public.finalize_tournament_results(tour);');
 IF md5(replace(pg_get_functiondef(target),chr(13),''))<>'2ee954e28fd893f0595c997e5cd82041'
 OR (SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl,
  'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
  FROM pg_proc WHERE oid=target) IS DISTINCT FROM metadata
 THEN RAISE EXCEPTION 'explicit_floor_results_hold_postcheck';END IF;
 DROP FUNCTION floor_private.finalize_tournament_results_floor_v1(uuid) RESTRICT;
END $hold$;
COMMIT;
