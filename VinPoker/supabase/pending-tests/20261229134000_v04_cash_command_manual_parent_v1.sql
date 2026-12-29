BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public;
DO $result$
DECLARE item record;
BEGIN
 FOR item IN SELECT * FROM (VALUES
   ('public.cashier_record_intent_cash_v2(uuid,bigint,uuid)','1cb8fc43999cb5d05be7e4a068015306',true),
   ('public.resolve_cashier_funding_cash_intent_v2(jsonb,text)','84fee023dd65980015ed84394b512eea',true),
   ('private.v04_cash_command_v1(uuid,bigint,uuid,text)','de37ded35074c0764b4bb5f9c1b1876a',false)
 ) AS expected(signature,digest,definer) LOOP
  IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(item.signature)
   AND p.proowner='postgres'::regrole AND p.prosecdef=item.definer
   AND p.proacl::text=CASE WHEN item.definer THEN '{postgres=X/postgres,authenticated=X/postgres}' ELSE '{postgres=X/postgres}' END
   AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=item.digest)
  THEN RAISE EXCEPTION 'v04_cash_command_result_drift %',item.signature; END IF;
 END LOOP;
END $result$;
ROLLBACK;
