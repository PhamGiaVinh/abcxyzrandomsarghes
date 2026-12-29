-- After 4836/4837. Only an already finalized dealer PT statement can be paid by a delegate.
-- No widening of the legacy balance writer, finalization, wage policy or monthly transition.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004838')
 OR to_regprocedure('private.require_payroll_v1(uuid,uuid,text)') IS NULL
 OR to_regclass('private.pt_cash_source_v1') IS NULL
 OR to_regclass('private.pt_functions_4838') IS NOT NULL
 THEN RAISE EXCEPTION 'pt_delegation_catalog'; END IF;
END $$;
-- The monthly require_payroll guard requires a period. PT locks its own statement instead.
CREATE FUNCTION private.require_pt_payment_4838(c uuid, locked boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $auth$
DECLARE a uuid:=auth.uid();
BEGIN
 IF locked THEN
  PERFORM FROM public.clubs WHERE id=c FOR SHARE;
  PERFORM FROM public.club_accountants WHERE club_id=c AND user_id=a FOR SHARE;
 END IF;
 IF private.payroll_can_v1(c,a,'pay') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 RETURN a;
END $auth$;
REVOKE ALL ON FUNCTION private.require_pt_payment_4838(uuid,boolean) FROM PUBLIC,anon,authenticated;
CREATE TABLE private.pt_functions_4838(signature text PRIMARY KEY, original text NOT NULL, installed text NOT NULL);
REVOKE ALL ON private.pt_functions_4838 FROM PUBLIC, anon, authenticated;
DO $patch$
DECLARE r record; before_sql text; after_sql text; target regprocedure;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)',
  'PERFORM public._assert_dealer_payroll_statement_actor(p_club_id);',
  'IF private.payroll_can_v1(p_club_id,auth.uid(),''submit'') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;',1),
 ('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)',
  'v_actor := public._assert_dealer_payroll_statement_actor(v_statement.club_id);',
  'v_actor := private.require_pt_payment_4838(v_statement.club_id,v_lock_club IS NOT NULL);',2)
 ) t(signature,needle,replacement,n) LOOP
  target:=r.signature::regprocedure;
  before_sql:=pg_get_functiondef(target);
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=target)
   OR (length(before_sql)-length(replace(before_sql,r.needle,'')))/length(r.needle)<>r.n
   OR (r.n=1 AND before_sql NOT LIKE '%x.club_id=p_club_id AND x.dealer_id=p_dealer_id%')
   OR (r.n=2 AND (before_sql NOT LIKE '%PAYROLL_STATEMENT_CONTEXT_CHANGED%'
    OR before_sql NOT LIKE '%floor_private.assert_pt_no_monthly_overlap_v1%'
    OR before_sql NOT LIKE '%where id = p_statement_id for update;%'))
   THEN RAISE EXCEPTION 'pt_delegation_drift %',target; END IF;
  after_sql:=replace(before_sql,r.needle,r.replacement);
  IF r.n=2 THEN
   -- Keep the post-wait authorization AND bind the reserved amount to the approved snapshot.
   after_sql:=replace(after_sql,'if v_settlement.status = ''paid'' or v_statement.pt_wage_payment_id is not null then',
   $guard$if v_settlement.club_id is distinct from v_statement.club_id
       or v_settlement.dealer_id is distinct from v_statement.dealer_id
       or v_settlement.amount_vnd is distinct from v_statement.net_amount_vnd
       or v_statement.net_amount_vnd is null or v_statement.net_amount_vnd <= 0 then
      raise exception 'PT_SETTLEMENT_MISMATCH' using errcode='23514';
    end if;
    if v_settlement.status = 'paid' or v_statement.pt_wage_payment_id is not null then$guard$);
   IF after_sql NOT LIKE '%PT_SETTLEMENT_MISMATCH%' THEN RAISE EXCEPTION 'pt_settlement_guard_drift'; END IF;
  END IF;
  EXECUTE after_sql;
  INSERT INTO private.pt_functions_4838 VALUES(r.signature,before_sql,pg_get_functiondef(target));
 END LOOP;
END $patch$;
COMMIT;
