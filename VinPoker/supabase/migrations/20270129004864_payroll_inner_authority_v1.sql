-- Required after 4863, before resuming payroll. Keep the calculation, state
-- transitions, amounts, payment records and audit writes unchanged.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $patch$
DECLARE
 r record;
 f regprocedure;
 src text;
 body text;
 old_gate text;
 new_gate text;
 changed text;
BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004864')
 OR to_regprocedure('private.require_payroll_v1(uuid,uuid,text)') IS NULL
 OR to_regprocedure('public.payroll_club_scope_v1(uuid,boolean)') IS NULL
 OR has_function_privilege('authenticated','public.calculate_dealer_payroll(uuid,date,date,integer)','EXECUTE')
 OR (SELECT count(*) FROM pg_proc p JOIN private.payroll_wrapper_backup_4836 b
     ON p.oid=b.signature::regprocedure WHERE p.proname IN ('transition_payroll_status_secure',
       'prepare_payroll_payment_secure','mark_payroll_paid_secure','reconcile_payroll_payment_secure')
       AND p.prosrc LIKE '%private.require_payroll_v1(%' AND p.prosrc NOT LIKE '%_is_payroll_accountant%')<>4
 THEN RAISE EXCEPTION 'payroll_inner_prerequisites'; END IF;
 FOR r IN SELECT * FROM (VALUES
  ('public.calculate_club_payroll(uuid,date,date)','e764deedc3f06da075bd51e35dfc9ff7','preview'),
  ('public.prepare_payroll_payment(uuid,uuid,text,text)','d08f03e663bff33aee5f0fced9726645','pay'),
  ('public.mark_payroll_paid(uuid,uuid,text,timestamptz,text)','f99374c8ee9fe86cdce8590f2f694475','pay'),
  ('public.reconcile_payroll_payment(uuid,uuid,text,text)','2e79b9effc3e5a7a86dfe022eb309a35','reconcile')
 ) reviewed(signature,digest,cap) LOOP
  f:=r.signature::regprocedure;
  SELECT replace(pg_get_functiondef(p.oid),chr(13),''),replace(p.prosrc,chr(13),'')
   INTO STRICT src,body FROM pg_proc p
   WHERE p.oid=f AND p.proowner='postgres'::regrole AND p.prosecdef
    AND md5(replace(p.prosrc,chr(13),''))=r.digest
    AND NOT has_function_privilege('anon',f,'EXECUTE')
    AND has_function_privilege('authenticated',f,'EXECUTE')=(r.cap='preview');
  IF r.cap='preview' THEN
   old_gate:=substring(body FROM $re$-- \[ACCT-GATE\][^;]+;\s*END IF;\s*IF NOT \([^;]+;\s*END IF;$re$);
   new_gate:=$g$IF public.payroll_club_scope_v1(p_club_id,true) IS NOT TRUE THEN
    RAISE insufficient_privilege;
  END IF;$g$;
  ELSE
   old_gate:=substring(body FROM $re$IF NOT \(\s*has_role\(p_user_id,[^;]+;\s*END IF;$re$);
   new_gate:=format($g$IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE insufficient_privilege;
  END IF;
  PERFORM private.require_payroll_v1(v_period.club_id,p_period_id,%L);$g$,r.cap);
  END IF;
  IF old_gate IS NULL OR length(body)-length(replace(body,old_gate,''))<>length(old_gate)
  THEN RAISE EXCEPTION 'payroll_inner_anchor %',f; END IF;
  changed:=replace(body,old_gate,new_gate);
  EXECUTE replace(src,body,changed);
  IF (SELECT prosrc FROM pg_proc WHERE oid=f) IS DISTINCT FROM changed
  THEN RAISE EXCEPTION 'payroll_inner_postcheck %',f; END IF;
 END LOOP;
END $patch$;
COMMIT;
