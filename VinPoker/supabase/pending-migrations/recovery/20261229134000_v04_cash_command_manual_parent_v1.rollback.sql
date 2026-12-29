-- Before any use only. After activation preserve receipts and repair forward.
-- CRITICAL pending. Select this variant only for the manual bank + V04 paid parent.
-- Alternative to 20261208041000. Drain cash writers and keep V04 inactive.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog,public;
LOCK TABLE private.v04_settings_v1, private.v04_intents_v1, public.cashier_buyin_movements IN SHARE ROW EXCLUSIVE MODE;
DO $unused$
BEGIN
 IF current_user<>'postgres' OR EXISTS (SELECT FROM private.v04_settings_v1 WHERE enabled)
   OR EXISTS (SELECT FROM private.v04_intents_v1)
   OR EXISTS (SELECT FROM public.cashier_buyin_movements WHERE v04_intent_id IS NOT NULL)
 THEN RAISE EXCEPTION 'v04_cash_command_in_use'; END IF;
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure
   AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
   AND md5(replace(pg_get_functiondef(oid),chr(13),''))='695b0615d711c7975ff4e18c94904de5')
 THEN RAISE EXCEPTION 'v04_cash_command_manual_parent_drift'; END IF;
END $unused$;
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
CREATE OR REPLACE FUNCTION public.cashier_record_intent_cash_v2(p_intent_id uuid,p_amount bigint,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 RETURN private.v04_record_funding_v1(p_intent_id,'cash',p_amount,'v04cash:'||p_request_id::text,auth.uid(),NULL);
END $$;
DROP FUNCTION public.resolve_cashier_funding_cash_intent_v2(jsonb,text) RESTRICT;
DROP FUNCTION private.v04_cash_command_v1(uuid,bigint,uuid,text) RESTRICT;
DO $restored$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.cashier_record_intent_cash_v2(uuid,bigint,uuid)'::regprocedure
  AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
  AND md5(replace(pg_get_functiondef(oid),chr(13),''))='6a2b3574a6dc614085436f85b1fa5a17')
 THEN RAISE EXCEPTION 'v04_cash_command_restore_drift'; END IF;
END $restored$;
COMMIT;
