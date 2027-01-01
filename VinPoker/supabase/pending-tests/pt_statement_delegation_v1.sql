-- Run through pt_statement_delegation_fixture.cjs, isolated database only.
CREATE SCHEMA floor_private;
CREATE FUNCTION floor_private.assert_pt_no_monthly_overlap_v1(uuid,jsonb) RETURNS void LANGUAGE sql AS $$SELECT$$;
CREATE FUNCTION public._assert_dealer_payroll_statement_actor(uuid) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN IF auth.uid()<>public.u(11) THEN RAISE insufficient_privilege; END IF; RETURN auth.uid(); END $$;
CREATE TABLE public.dealers(id uuid,club_id uuid);
INSERT INTO public.dealers VALUES(u(41),u(1));
CREATE TABLE public.dealer_payroll_statements(id uuid PRIMARY KEY,club_id uuid,dealer_id uuid,
 statement_kind text DEFAULT 'part_time_settlement',state text DEFAULT 'finalized',net_amount_vnd bigint DEFAULT 120000,
 request_id uuid,finalized_at timestamptz DEFAULT now(),statement_hash text DEFAULT 'test',source_snapshot jsonb DEFAULT '{}',pt_wage_payment_id uuid);
CREATE TABLE public.dealer_pt_wage_settlements(id uuid,statement_id uuid,dealer_id uuid,club_id uuid,
 amount_vnd bigint,minutes_reserved int,hourly_rate_vnd_snapshot int,covered_from timestamptz,covered_to timestamptz,
 accrual_policy_snapshot jsonb,payment_id uuid,status text DEFAULT 'finalized');
ALTER TABLE public.dealer_pt_wage_payments ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD minutes_paid int, ADD hourly_rate_vnd_snapshot int, ADD covered_from timestamptz, ADD covered_to timestamptz,
 ADD created_by uuid, ADD payment_reference text, ADD idempotency_key text, ADD note text,
 ADD accrual_policy_snapshot jsonb, ADD statement_id uuid UNIQUE;
CREATE TABLE public.payroll_audit_log(table_name text,record_id uuid,club_id uuid,action text,new_values jsonb,changed_by uuid,reason text);
INSERT INTO public.dealer_payroll_statements(id,club_id,dealer_id,request_id) SELECT u(n),u(1),u(41),u(n+100) FROM generate_series(51,54) n;
INSERT INTO public.dealer_pt_wage_settlements(id,statement_id,dealer_id,club_id,amount_vnd)
 SELECT u(n+10),u(n),u(41),u(1),CASE WHEN n=52 THEN 1 ELSE 120000 END FROM generate_series(51,54) n;
-- WRITERS
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 IF public.get_part_time_payroll_statement_status_v1(u(1),u(41),u(151))->>'statement_id' IS DISTINCT FROM u(51)::text THEN RAISE EXCEPTION 'read'; END IF;
 BEGIN PERFORM public.get_part_time_payroll_statement_status_v1(u(2),u(41)); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.pay_finalized_part_time_payroll_statement(u(51),'bank'); RAISE EXCEPTION 'no grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',true);
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ DECLARE a jsonb; b jsonb; BEGIN
 BEGIN PERFORM public.pay_finalized_part_time_payroll_statement(u(52),'cash'); RAISE EXCEPTION 'amount'; EXCEPTION WHEN check_violation THEN NULL; END;
 a:=public.pay_finalized_part_time_payroll_statement(u(51),'cash',NULL,'test-one');
 b:=public.pay_finalized_part_time_payroll_statement(u(51),'cash',NULL,'test-one');
 IF a->>'payment_id' IS DISTINCT FROM b->>'payment_id' OR (SELECT count(*) FROM public.payroll_audit_log)<>1
 OR (SELECT count(*) FROM private.pt_cash_source_v1 WHERE source='club_vault' AND amount=120000 AND payer=u(31))<>1
 THEN RAISE EXCEPTION 'duplicate or wrong fund'; END IF;
 PERFORM public.pay_finalized_part_time_payroll_statement(u(53),'bank',NULL,'test-two');
 IF (SELECT count(*) FROM private.pt_cash_source_v1)<>1 THEN RAISE EXCEPTION 'bank posted to vault'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',false);
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 BEGIN PERFORM public.pay_finalized_part_time_payroll_statement(u(54),'cash'); RAISE EXCEPTION 'revoked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
\i supabase/pending-migrations/ROLLBACK_20270129004838_pt_statement_delegation_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM public.dealer_pt_wage_payments)<>2 THEN RAISE EXCEPTION 'lost payment'; END IF;
 BEGIN PERFORM public.get_part_time_payroll_statement_status_v1(u(1),u(41)); RAISE EXCEPTION 'rollback'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
