-- Forward hold for the exact pending Floor-scope patch only. Preserve all
-- ranking evidence, official results, receipts, payments and membership rows.
BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';
DO $hold$
DECLARE item record; target oid; definition text; before_metadata jsonb;
 anchor text:='NOT(public.is_club_floor(actor,club) OR public.is_club_cashier(actor,club) OR public.is_club_admin(actor,club)';
 replacement text:='NOT(public.is_club_cashier(actor,club) OR public.is_club_admin(actor,club)';
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'ranking_floor_hold_actor';END IF;
 FOR item IN SELECT * FROM (VALUES
  ('public.get_tournament_ranking_review_v1(uuid)','22ab9eea1a8480bbdf3489a509b682e4','112684d4f9571a79322cdb494731b3f0'),
  ('public.confirm_tournament_ranking_review_v1(uuid,text,uuid[],uuid,uuid)','223b96e637c7c244a11d65d4b321fe82','fd206d2a03c06eb890b96494f5dc7006')
 )v(signature,patched_hash,parent_hash) LOOP
  target:=item.signature::regprocedure;
  definition:=replace(pg_get_functiondef(target),chr(13),'');
  IF md5(definition)<>item.patched_hash
  OR (SELECT proowner<>'postgres'::regrole OR NOT prosecdef FROM pg_proc WHERE oid=target)
  OR array_length(string_to_array(definition,anchor),1)<>2
  THEN RAISE EXCEPTION 'ranking_floor_hold_catalog_drift:%',item.signature;END IF;
  SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,
   'acl',proacl,'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
  INTO before_metadata FROM pg_proc WHERE oid=target;
  EXECUTE replace(definition,anchor,replacement);
  IF md5(replace(pg_get_functiondef(target),chr(13),''))<>item.parent_hash
  OR (SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,
   'acl',proacl,'volatility',provolatile,'result',prorettype,'args',proargtypes::text,'defaults',pronargdefaults)
   FROM pg_proc WHERE oid=target) IS DISTINCT FROM before_metadata
  THEN RAISE EXCEPTION 'ranking_floor_hold_metadata_drift:%',item.signature;END IF;
 END LOOP;
END $hold$;
COMMIT;
