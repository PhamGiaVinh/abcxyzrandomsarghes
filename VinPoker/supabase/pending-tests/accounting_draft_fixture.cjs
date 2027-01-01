// PG17 disposable only. Exercise the save wrappers and real request journal.
// A counting sink stands in for the amount engine. No money calculations here.
const fs=require('node:fs');
const read=p=>fs.readFileSync('supabase/migrations/'+p,'utf8').replaceAll('\r\n','\n');
const setup=require('node:child_process').execFileSync(process.execPath,['supabase/pending-tests/payroll_retirement_fixture.cjs'],{encoding:'utf8'}).split('\\i supabase/pending-tests/payroll_retirement_v1.sql')[0];
const binding=read('20261235000000_dealer_payroll_actor_binding.sql');
const secure=binding.slice(binding.indexOf('CREATE OR REPLACE FUNCTION public.save_payroll_period_secure('),binding.indexOf('-- Only the documented approval graph'))
 .replace('  v_uid := public.assert_payroll_actor(p_club_id);',[
 '  IF public._is_payroll_accountant(p_club_id) THEN   -- [ACCT] accountant may save drafts',
 '    v_uid := auth.uid();','  ELSE','    v_uid := public.assert_payroll_actor(p_club_id);','  END IF;'].join('\n'));
const receipt=read('20270128000168_payroll_save_durable_receipt_v2.sql');
console.log(setup, String.raw`
CREATE SCHEMA floor_private;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE FUNCTION public._is_payroll_accountant(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT EXISTS(SELECT FROM public.club_accountants WHERE club_id=$1 AND user_id=auth.uid())$$;
CREATE OR REPLACE FUNCTION public.assert_payroll_actor(uuid) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN IF NOT public.payroll_club_scope_v1($1,false) THEN RAISE insufficient_privilege; END IF; RETURN auth.uid(); END $$;
CREATE TABLE public.saves(club uuid,actor uuid);
CREATE FUNCTION public.save_payroll_period(uuid,int,int,date,date,jsonb,uuid) RETURNS uuid LANGUAGE sql AS $$
 INSERT INTO public.saves VALUES($1,$7);SELECT public.u(41)
$$;
REVOKE ALL ON FUNCTION public.save_payroll_period(uuid,int,int,date,date,jsonb,uuid) FROM PUBLIC,authenticated,anon;
`,secure,'BEGIN;\n'+receipt.slice(receipt.indexOf('CREATE TABLE floor_private.')),String.raw`
\i supabase/migrations/20270128000169_payroll_save_cancel_unresolved_request_v2.sql
\i supabase/migrations/20270129004861_accounting_draft_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 BEGIN PERFORM save_payroll_period_secure(u(1),2027,1,NULL,NULL,'[]'); RAISE EXCEPTION 'owner saved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM save_payroll_period_v2(u(1),2027,1,NULL,NULL,'[]',u(91)); RAISE EXCEPTION 'owner retry'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM cancel_unresolved_payroll_save_v2(u(91),u(1),2027,1); RAISE EXCEPTION 'owner cancel'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ DECLARE a jsonb; BEGIN
 BEGIN PERFORM save_payroll_period_v2(u(2),2027,1,NULL,NULL,'[]',u(91)); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 a:=save_payroll_period_v2(u(1),2027,1,NULL,NULL,'[]',u(91));
 IF a->>'outcome' IS DISTINCT FROM 'saved' OR a IS DISTINCT FROM save_payroll_period_v2(u(1),2027,1,NULL,NULL,'[]',u(91))
 OR get_payroll_save_receipt_v2(u(91),u(1)) IS DISTINCT FROM a THEN RAISE EXCEPTION 'retry'; END IF;
 PERFORM cancel_unresolved_payroll_save_v2(u(92),u(1),2027,1);
 BEGIN PERFORM save_payroll_period_v2(u(1),2027,1,NULL,NULL,'[]',u(92)); RAISE EXCEPTION 'cancelled'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
RESET ROLE;
DELETE FROM public.club_accountants WHERE id=u(21);
DO $$ BEGIN
 BEGIN PERFORM save_payroll_period_v2(u(1),2027,1,NULL,NULL,'[]',u(91)); RAISE EXCEPTION 'retired'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\i supabase/pending-migrations/ROLLBACK_20270129004861_accounting_draft_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM floor_private.payroll_save_receipts_v2)<>2 OR (SELECT count(*) FROM saves WHERE actor=u(31) AND club=u(1))<>1 THEN RAISE EXCEPTION 'history'; END IF;
END $$;`);