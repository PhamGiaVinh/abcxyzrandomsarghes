-- CRITICAL alternate for PT421 C with 304 present and 284 absent. Never pair with 284.
-- Preserve the 304 core. Only propagate technical exceptions from the bank wrapper.
-- On mismatch the transaction aborts. After commit, hold settlement intake and review
-- a forward repair before resuming. Never replay historical terminal settlements.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $patch$ DECLARE definition text;owner_before oid;acl_before aclitem[];config_before text[];
anchor text:=$needle$      EXCEPTION WHEN OTHERS THEN
        v_outcome := 'flagged_not_pending';
        v_reason := left(coalesce(SQLERRM, 'fnb_settle_exception'), 200);
      END;$needle$;
BEGIN
 IF current_user <> 'postgres'
  OR EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations
             WHERE version IN ('20270128000284','20261222030102'))
  OR NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20270128000304')
  OR md5(pg_get_functiondef('public.fnb_settle_bank_paid(uuid,uuid)'::regprocedure))
     IS DISTINCT FROM '4a91a85ea7f49e05d47a6b5e2ba20241'
  OR 2 <> (SELECT count(*) FROM pg_proc
           WHERE oid IN ('public.fnb_settle_bank_paid(uuid,uuid)'::regprocedure,
                         'public.settle_bank_transaction(uuid,boolean)'::regprocedure)
             AND proowner='postgres'::regrole AND prosecdef
             AND proconfig=ARRAY['search_path=public']
             AND proacl='{postgres=X/postgres,service_role=X/postgres}'::aclitem[])
 THEN RAISE EXCEPTION 'FNB_AFTER304_CATALOG_OR_AUTHORITY_DRIFT'; END IF;
 SELECT pg_get_functiondef(oid),proowner,proacl,proconfig INTO STRICT definition,owner_before,acl_before,config_before
 FROM pg_proc WHERE oid='public.settle_bank_transaction(uuid,boolean)'::regprocedure AND prosecdef;
 IF md5(definition)<>'1fd77b3e02d0317c4a838aeef28646cf'
  OR (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'FNB_AFTER304_PARENT_OR_SEAM_DRIFT';END IF;
 EXECUTE replace(definition,anchor,$replacement$      EXCEPTION WHEN OTHERS THEN
        -- Technical failures are not business-terminal receipts. Preserve SQLSTATE so
        -- the caller reports failure; retry revalidates the same locked bank event.
        RAISE;
      END;$replacement$);
 IF md5(pg_get_functiondef('public.settle_bank_transaction(uuid,boolean)'::regprocedure))<>'a168fe83773001f1f448e25ff2aab3ab'
  OR NOT(SELECT proowner=owner_before AND proacl IS NOT DISTINCT FROM acl_before AND proconfig IS NOT DISTINCT FROM config_before AND prosecdef
  FROM pg_proc WHERE oid='public.settle_bank_transaction(uuid,boolean)'::regprocedure)
  OR NOT has_function_privilege('service_role','public.settle_bank_transaction(uuid,boolean)','EXECUTE')
  OR has_function_privilege('authenticated','public.settle_bank_transaction(uuid,boolean)','EXECUTE')
  OR has_function_privilege('anon','public.settle_bank_transaction(uuid,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'FNB_AFTER304_AUTHORITY_CHANGED';END IF;
END $patch$;
COMMIT;
