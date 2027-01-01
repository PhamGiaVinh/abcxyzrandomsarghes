// Generate SQL for a fresh disposable PG17 fixture. No linked database.
const {execFileSync}=require('node:child_process');
const read=file=>require('node:fs').readFileSync('supabase/migrations/'+file,'utf8').replaceAll('\r\n','\n');
const setup=execFileSync(process.execPath,['supabase/pending-tests/staff_fund_fixture.cjs'],{encoding:'utf8'}).replaceAll('\r\n','\n');
const marker='SET ROLE authenticated;\nDO $$ DECLARE a jsonb; b jsonb;';
if(!setup.includes(marker))throw Error('staff fixture drift');
const dealer=read('20270128000313_dealer_direct_pt_payment_wait_authority_v1.sql')
 .replaceAll("or public.has_role(v_actor, 'club_admin'::app_role)",'')
 .replaceAll('or exists (select 1 from public.club_cashiers cc where cc.club_id = v_dealer.club_id and cc.user_id = v_actor)','or public.payroll_club_scope_v1(v_dealer.club_id, false)');
const actions=read('20270129004836_payroll_actions_v1.sql');
console.log(setup.split(marker)[0],dealer,
 actions.slice(actions.indexOf('CREATE FUNCTION public.payroll_actions_v1'),actions.indexOf('REVOKE ALL ON FUNCTION private.payroll_can_v1')),
 String.raw`
CREATE TABLE public.profiles(user_id uuid,display_name text);
ALTER TABLE public.dealers ADD status text DEFAULT 'active', ADD employment_type text DEFAULT 'part_time';
CREATE OR REPLACE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql AS $$SELECT $1=u(99)$$;
INSERT INTO public.payroll_periods VALUES(u(61),u(1),u(31),u(31));
-- INSTALL
\i supabase/migrations/20270129004859_pt_guards_v1.sql
-- CASES
SET test.actor='00000000-0000-4000-8000-000000000099';
DO $$ BEGIN
 BEGIN PERFORM public.pay_staff_pt_balance(u(80),'bank'); RAISE EXCEPTION 'legacy staff'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.pay_part_time_balance(u(41),'bank'); RAISE EXCEPTION 'legacy dealer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.staff_pt_wage_payments(club_id,staff_id,paid_by,amount_vnd,payment_method) VALUES(u(1),u(80),u(99),30000,'bank'); RAISE EXCEPTION 'unguarded bank'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 IF (public.payroll_actions_v1(u(1))->>'submit')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'owner submit'; END IF;
 BEGIN PERFORM private.require_payroll_v1(u(1),u(61),'submit'); RAISE EXCEPTION 'owner writes'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM private.require_payroll_v1(u(1),u(61),'approve');
 PERFORM public.pay_staff_pt_balance(u(80),'bank','test','unique');
 PERFORM public.pay_staff_pt_balance(u(80),'bank','test','unique');
 BEGIN UPDATE public.staff_pt_wage_payments SET voided_at=now(); RAISE EXCEPTION 'changed original'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 IF NOT (public.payroll_actions_v1(u(1))->>'submit')::boolean THEN RAISE EXCEPTION 'missing submit'; END IF;
 PERFORM private.require_payroll_v1(u(1),u(61),'submit');
 BEGIN PERFORM private.require_payroll_v1(u(1),u(61),'approve'); RAISE EXCEPTION 'self approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.staff_pt_wage_payments(club_id,staff_id,paid_by,amount_vnd,payment_method) VALUES(u(2),u(81),u(31),30000,'bank'); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.pay_finalized_part_time_payroll_statement(u(51),'bank','ref','twice');
 PERFORM public.pay_finalized_part_time_payroll_statement(u(51),'bank','ref','twice');
 IF (SELECT sum(amount_vnd) FROM public.staff_pt_wage_payments)<>30000 OR (SELECT sum(amount_vnd) FROM public.dealer_pt_wage_payments)<>120000 OR EXISTS(TABLE private.pt_cash_source_v1) THEN RAISE EXCEPTION 'conservation'; END IF;
END $$;
\i supabase/pending-migrations/ROLLBACK_20270129004859_pt_guards_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM public.staff_pt_wage_payments)<>1 OR (SELECT count(*) FROM public.dealer_pt_wage_payments)<>1 THEN RAISE EXCEPTION 'lost history'; END IF;
END $$;`);