-- Required with 4836, before resuming any payroll writer. No changes to amounts or receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 r record;
 original text;
 installed text;
 gate text;
 stop_at int;
 start_at int;
 target regprocedure;
BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004863')
 OR to_regprocedure('private.require_payroll_v1(uuid,uuid,text)') IS NULL
 THEN RAISE EXCEPTION 'payroll_enforcement_catalog_drift'; END IF;
 FOR r IN SELECT * FROM (VALUES
   ('public.transition_payroll_status_secure(uuid,text,text,text)','95a7f3ba669cc88d5101b0bca56235d9'),
   ('public.prepare_payroll_payment_secure(uuid,text,text)','5c7c90027f2facaa99674cfaade74ce3'),
   ('public.mark_payroll_paid_secure(uuid,text,timestamptz,text)','5f8bedca932f946530a0e35bbc1da0da'),
   ('public.reconcile_payroll_payment_secure(uuid,text,text)','b3cde4a02e2012f5b397ef620d7131a6')
 ) AS reviewed(signature,expected) LOOP
  target:=r.signature::regprocedure;
  SELECT pg_get_functiondef(p.oid),replace(p.prosrc,chr(13),'') INTO STRICT original,installed
  FROM pg_proc p JOIN private.payroll_wrapper_backup_4836 b ON b.signature=r.signature
  WHERE p.oid=target AND p.prosecdef AND p.proowner='postgres'::regrole
    AND pg_get_functiondef(p.oid)=b.installed
    AND md5(replace(p.prosrc,chr(13),''))=r.expected
    AND has_function_privilege('authenticated',target,'EXECUTE')
    AND NOT has_function_privilege('anon',target,'EXECUTE');
  -- Retain the exact per-action check installed by 4836 for every actor.
  start_at:=strpos(installed,'IF public._is_payroll_accountant(v_club_id)');
  gate:=substring(installed FROM '(v_uid := private[.]require_payroll_v1[(][^;]+;)');
  stop_at:=strpos(installed,gate||E'\n  END IF;');
  IF gate IS NULL OR start_at=0 OR stop_at<=start_at THEN RAISE EXCEPTION 'payroll_gate_missing %',target; END IF;
  installed:=left(installed,start_at-1)||gate||substr(installed,stop_at+length(gate||E'\n  END IF;'));
  IF installed LIKE '%_is_payroll_accountant%' OR installed LIKE '%v_uid := auth.uid()%'
  THEN RAISE EXCEPTION 'payroll_gate_incomplete %',target; END IF;
  EXECUTE replace(replace(original,chr(13),''),(SELECT replace(prosrc,chr(13),'') FROM pg_proc WHERE oid=target),installed);
  IF (SELECT prosrc FROM pg_proc WHERE oid=target) IS DISTINCT FROM installed
  THEN RAISE EXCEPTION 'payroll_gate_postcheck %',target; END IF;
 END LOOP;
END $patch$;
COMMIT;
