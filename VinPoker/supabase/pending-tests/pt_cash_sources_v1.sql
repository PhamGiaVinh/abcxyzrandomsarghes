\set ON_ERROR_STOP on
-- Empty local fixture. No linked project or production receipt writes.
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('test.actor')::uuid$$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE TABLE public.clubs(id uuid PRIMARY KEY,owner_id uuid);
CREATE TABLE public.club_accountants(id uuid PRIMARY KEY,club_id uuid,user_id uuid);
CREATE TABLE public.dealer_pt_wage_payments(id uuid PRIMARY KEY,club_id uuid,dealer_id uuid,paid_by uuid,paid_at timestamptz DEFAULT now(),amount_vnd bigint,payment_method text,voided_at timestamptz);
CREATE TABLE public.staff_pt_wage_payments(LIKE public.dealer_pt_wage_payments INCLUDING ALL);
ALTER TABLE public.staff_pt_wage_payments RENAME COLUMN dealer_id TO staff_id;
INSERT INTO public.clubs VALUES(u(1),u(11)),(u(2),u(12));
INSERT INTO public.club_accountants VALUES(u(21),u(1),u(31));
CREATE FUNCTION private.payroll_can_v1(c uuid,a uuid,cap text) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT FROM public.clubs WHERE id=c AND owner_id=a)
 OR (cap='submit' AND EXISTS(SELECT FROM public.club_accountants WHERE club_id=c AND user_id=a));
$$;
INSERT INTO public.dealer_pt_wage_payments VALUES(u(91),u(1),u(41),u(11),now(),100,'cash',NULL);
\ir ../pending-migrations/20270129004837_pt_cash_sources_v1.sql
SET test.actor='00000000-0000-4000-8000-000000000011';
INSERT INTO public.dealer_pt_wage_payments VALUES(u(92),u(1),u(41),u(11),now(),120000,'cash',NULL);
INSERT INTO public.staff_pt_wage_payments VALUES(u(93),u(1),u(42),u(11),now(),80000,'cash',NULL);
INSERT INTO public.dealer_pt_wage_payments VALUES(u(94),u(1),u(41),u(11),now(),50000,'bank_transfer',NULL);
INSERT INTO public.dealer_pt_wage_payments VALUES(u(95),u(1),u(41),u(11),now(),40000,'cash',NULL);
UPDATE public.dealer_pt_wage_payments SET voided_at=now() WHERE id=u(95);
SET ROLE authenticated;
DO $$ DECLARE r jsonb:=public.pt_cash_report_v1(u(1),now()-interval '1 hour',now()+interval '1 hour'); BEGIN
 IF (r->>'outstanding')::bigint IS DISTINCT FROM 120000 OR (r->>'vault')::bigint IS DISTINCT FROM 120000 OR (r->>'separate')::bigint IS DISTINCT FROM 80000
 OR (r->>'unclassified')::int IS DISTINCT FROM 1 OR r->'legacy'->0->>'id' IS DISTINCT FROM u(91)::text OR jsonb_array_length(r->'pending')<>1 THEN RAISE EXCEPTION 'scope or totals'; END IF;
 BEGIN PERFORM public.pt_cash_match_v1(u(1),u(92),110000,'V-1'); RAISE EXCEPTION 'mismatch'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.pt_cash_match_v1(u(1),u(93),80000,'S-1'); RAISE EXCEPTION 'staff matched as vault'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 PERFORM public.pt_cash_report_v1(u(1),now()-interval '1 day',now()+interval '1 day');
 BEGIN PERFORM public.pt_cash_match_v1(u(1),u(92),120000,'V-1'); RAISE EXCEPTION 'accountant without rights'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.pt_cash_match_v1(u(1),u(92),120000,'V-1');
SELECT public.pt_cash_match_v1(u(1),u(92),120000,'V-1');
DO $$ DECLARE r jsonb:=public.pt_cash_report_v1(u(1),now()-interval '1 hour',now()+interval '1 hour'); BEGIN
 IF (r->>'outstanding')::bigint IS DISTINCT FROM 0 OR (r->>'matched')::bigint IS DISTINCT FROM 120000 OR jsonb_array_length(r->'pending')<>0 THEN RAISE EXCEPTION 'not reconciled'; END IF;
 BEGIN PERFORM public.pt_cash_match_v1(u(1),u(92),120000,'V-2'); RAISE EXCEPTION 'overwrite'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.pt_cash_report_v1(u(2),now()-interval '1 hour',now()); RAISE EXCEPTION 'other club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000055';
DO $$ BEGIN
 BEGIN PERFORM public.pt_cash_report_v1(u(1),now()-interval '1 day',now()); RAISE EXCEPTION 'operator'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 BEGIN INSERT INTO public.dealer_pt_wage_payments VALUES(u(96),u(1),u(41),u(55),now(),75000,'cash',NULL);
 RAISE EXCEPTION 'operator paid'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.dealer_pt_wage_payments SET amount_vnd=1 WHERE id=u(92); RAISE EXCEPTION 'changed'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
UPDATE public.dealer_pt_wage_payments SET voided_at=now() WHERE id=u(92);
DO $$ DECLARE r jsonb:=public.pt_cash_report_v1(u(1),now()-interval '1 day',now()+interval '1 day'); BEGIN
 IF (r->>'vault')::bigint IS DISTINCT FROM 0 OR (r->>'matched')::bigint IS DISTINCT FROM 0 OR r->'vouchers'->0->>'voided' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'void history'; END IF;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004837_pt_cash_sources_v1.sql
DO $$ BEGIN IF (SELECT count(*) FROM public.dealer_pt_wage_payments)<>4 THEN RAISE EXCEPTION 'changed history'; END IF; END $$;
