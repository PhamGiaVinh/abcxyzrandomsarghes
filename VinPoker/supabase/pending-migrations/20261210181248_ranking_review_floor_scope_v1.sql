-- Pending after canonical296 and results424/425. Floor reviews the same club's
-- ranking without acquiring Cashier privileges. Preserve all ranking evidence,
-- immutable results, receipts, money paths and the server-only finalizer.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $patch$
DECLARE item record; target oid; definition text; before_metadata jsonb;
 anchor text:='NOT(public.is_club_cashier(actor,club) OR public.is_club_admin(actor,club)';
 replacement text:='NOT(public.is_club_floor(actor,club) OR public.is_club_cashier(actor,club) OR public.is_club_admin(actor,club)';
BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('public.is_club_floor(uuid,uuid)'::regprocedure),chr(13),''))<>'28967d0f86ef7c2ed5c583884a67214c'
 OR (SELECT proowner<>'postgres'::regrole FROM pg_proc WHERE oid='public.is_club_floor(uuid,uuid)'::regprocedure)
 OR md5(replace(pg_get_functiondef('public.finalize_tournament_results_v1(jsonb)'::regprocedure),chr(13),''))<>'2ee954e28fd893f0595c997e5cd82041'
 OR md5(replace(pg_get_functiondef('public.get_tournament_results_finalization_receipt_v1(jsonb)'::regprocedure),chr(13),''))<>'179ba359125f4e22ae6ef42ae633ce7e'
 OR to_regclass('floor_private.tournament_results_receipts424') IS NULL
 OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261210181248')
 THEN RAISE EXCEPTION 'ranking_floor_scope_dependency_drift';END IF;
 FOR item IN SELECT * FROM (VALUES
  ('public.get_tournament_ranking_review_v1(uuid)','112684d4f9571a79322cdb494731b3f0'),
  ('public.confirm_tournament_ranking_review_v1(uuid,text,uuid[],uuid,uuid)','fd206d2a03c06eb890b96494f5dc7006')
 )v(signature,parent_hash) LOOP
  target:=item.signature::regprocedure;
  definition:=replace(pg_get_functiondef(target),chr(13),'');
  IF md5(definition)<>item.parent_hash
  OR (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid=target)
  OR (SELECT array_agg(pg_get_userbyid(a.grantee)::text ORDER BY pg_get_userbyid(a.grantee)::text)
   FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE p.oid=target AND a.privilege_type='EXECUTE') IS DISTINCT FROM ARRAY['authenticated','postgres']::text[]
  OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a
   WHERE p.oid=target AND (a.is_grantable OR a.grantor<>p.proowner))
  OR array_length(string_to_array(definition,anchor),1)<>2
  THEN RAISE EXCEPTION 'ranking_floor_scope_parent_drift:%',item.signature;END IF;
  SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,
   'acl',proacl,'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
  INTO before_metadata FROM pg_proc WHERE oid=target;
  EXECUTE replace(definition,anchor,replacement);
  IF (SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,
   'acl',proacl,'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
   FROM pg_proc WHERE oid=target) IS DISTINCT FROM before_metadata
  OR replace(pg_get_functiondef(target),chr(13),'') IS DISTINCT FROM replace(definition,anchor,replacement)
  THEN RAISE EXCEPTION 'ranking_floor_scope_metadata_drift:%',item.signature;END IF;
 END LOOP;
END $patch$;
COMMIT;
