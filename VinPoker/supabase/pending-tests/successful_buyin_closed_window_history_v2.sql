-- Read-only catalog postcheck; actor/closed-window/financial runtime cases are
-- recorded separately with genuine Auth/REST/Edge/browser on owned TEST clones.
DO $check$
DECLARE fn oid:=to_regprocedure('public.cashier_create_buyin_intent_v2(uuid,uuid)');
BEGIN
 IF fn IS NULL OR md5(replace(pg_get_functiondef(fn),chr(13),''))
  IS DISTINCT FROM '2727397ef7f5a1fb7e26806ffdf70e21' THEN
  RAISE EXCEPTION 'v04_closed_history_postcheck_definition';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=fn AND pg_get_userbyid(proowner)='postgres'
  AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
  AND proconfig=ARRAY['search_path=""']::text[] AND prosecdef)
 OR has_function_privilege('anon',fn,'execute')
 OR NOT has_function_privilege('authenticated',fn,'execute')
 OR has_function_privilege('service_role',fn,'execute') THEN
  RAISE EXCEPTION 'v04_closed_history_postcheck_authority';
 END IF;
END $check$;
