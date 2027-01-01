-- CLI scaffold 20261208081053. Pending only; no production approval.
-- Recover the caller's existing quote/history when new intake is unavailable.
-- No admission, quota, price, movement, acceptance or privilege changes.
-- Deploy with the verified cutoff-guidance UI. Hold new intake for compensation;
-- retain this read path and all history rather than deleting/repricing receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $history$
DECLARE fn oid:=to_regprocedure('public.cashier_create_buyin_intent_v2(uuid,uuid)');
 before_def text;after_def text;before_meta jsonb;after_meta jsonb;applied boolean;
 anchor constant text:=$anchor$ IF NOT coalesce(enabled,false) OR NOT public.cashier_tour_active_v1(t.club_id) THEN RETURN jsonb_build_object('ok',false,'error','v04_disabled');END IF;$anchor$;
 addition constant text:=$addition$ -- Existing caller-owned history remains readable; unavailable intake never creates a new quote.
 IF NOT coalesce(enabled,false) OR NOT public.cashier_tour_active_v1(t.club_id)
 OR t.status IN('completed','cancelled') OR public.is_tournament_registration_closed(t.id)
 OR(t.start_time IS NOT NULL AND t.start_time<clock_timestamp()-interval '1 hour') THEN
  SELECT * INTO i FROM private.v04_intents_v1 WHERE player_id=actor AND request_id=p_request_id;
  IF FOUND THEN
   IF i.tournament_id<>p_tournament_id THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
   RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);
  END IF;
  SELECT * INTO i FROM private.v04_intents_v1 WHERE tournament_id=t.id AND player_id=actor
   ORDER BY created_at DESC,id DESC LIMIT 1;
  IF FOUND THEN RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);END IF;
 END IF;
$addition$;
BEGIN
 IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=$1)'
   INTO applied USING '20261208081053';
  IF applied THEN RAISE EXCEPTION 'v04_closed_history_migration_collision';END IF;
 END IF;
 IF current_user<>'postgres' OR fn IS NULL THEN RAISE EXCEPTION 'v04_closed_history_parent_drift';END IF;
 SELECT replace(pg_get_functiondef(p.oid),chr(13),''),
  jsonb_build_object('owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'config',p.proconfig,
   'definer',p.prosecdef,'volatility',p.provolatile,'args',p.proargnames,'returnType',p.prorettype)
  INTO before_def,before_meta FROM pg_proc p WHERE p.oid=fn;
 IF md5(before_def) IS DISTINCT FROM '39a911faab6866a81b3a3fdefe4bff7f'
 OR before_meta->>'owner' IS DISTINCT FROM 'postgres'
 OR before_meta->>'acl' IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
 OR before_meta->'config' IS DISTINCT FROM '["search_path=\"\""]'::jsonb
 OR before_meta->>'definer' IS DISTINCT FROM 'true'
 OR to_regclass('private.v04_intents_v1') IS NULL
 OR to_regprocedure('private.v04_intent_receipt_v1(uuid)') IS NULL
 OR (length(before_def)-length(replace(before_def,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'v04_closed_history_parent_drift';
 END IF;
 EXECUTE replace(before_def,anchor,addition||anchor);
 SELECT replace(pg_get_functiondef(p.oid),chr(13),''),
  jsonb_build_object('owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'config',p.proconfig,
   'definer',p.prosecdef,'volatility',p.provolatile,'args',p.proargnames,'returnType',p.prorettype)
  INTO after_def,after_meta FROM pg_proc p WHERE p.oid=fn;
 IF before_meta IS DISTINCT FROM after_meta OR replace(after_def,addition,'') IS DISTINCT FROM before_def THEN
  RAISE EXCEPTION 'v04_closed_history_unexpected_catalog_delta';
 END IF;
END $history$;
COMMIT;
