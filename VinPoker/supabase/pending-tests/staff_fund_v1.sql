DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;
CREATE TYPE public.app_role AS ENUM ('super_admin');
CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE FUNCTION public.payroll_club_scope_v1(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$SELECT EXISTS(SELECT FROM public.clubs WHERE id=$1 AND owner_id=auth.uid())$$;
CREATE TABLE public.staff(id uuid,club_id uuid,full_name text,employment_type text,status text,hourly_rate_vnd int,deleted_at timestamptz);
CREATE TABLE public.staff_attendance(staff_id uuid,status text,check_in_time timestamptz,check_out_time timestamptz);
ALTER TABLE public.staff_pt_wage_payments ALTER COLUMN id SET DEFAULT gen_random_uuid(),
 ADD minutes_paid int, ADD hourly_rate_vnd_snapshot int, ADD covered_from timestamptz, ADD covered_to timestamptz,
 ADD created_by uuid, ADD payment_reference text, ADD idempotency_key text, ADD note text;
INSERT INTO public.staff VALUES(u(80),u(1),'TEST','part_time','active',60001,NULL),(u(81),u(2),'OTHER','part_time','active',60001,NULL);
INSERT INTO public.staff_attendance VALUES(u(80),'checked_out',now()-interval '2 hours',now()-interval '1 hour 30 minutes');
-- WRITERS
SET ROLE authenticated;
DO $$ DECLARE a jsonb; b jsonb; BEGIN
 IF jsonb_array_length(public.staff_pt_fund_list_v1(u(1))->'staff')<>1 THEN RAISE EXCEPTION 'club'; END IF;
 BEGIN PERFORM public.confirm_staff_pt_cash_v1(u(31),u(2),u(80),u(90),30000,30,false); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.confirm_staff_pt_cash_v1(u(11),u(1),u(80),u(90),30000,30,false); RAISE EXCEPTION 'actor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30001,30,false); RAISE EXCEPTION 'amount'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'cash_confirmation_changed' THEN RAISE; END IF; END;
 IF public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,true) IS NOT NULL THEN RAISE EXCEPTION 'check wrote'; END IF;
 a:=public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,false);
 b:=public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,true);
 IF a IS DISTINCT FROM b OR a->>'source' IS DISTINCT FROM 'staff_fund'
 OR public.confirm_staff_pt_cash_v1(u(31),u(1),u(80),u(90),30000,30,false) IS DISTINCT FROM a THEN RAISE EXCEPTION 'recovery'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000099';
DO $$ BEGIN
 BEGIN PERFORM public.staff_pt_fund_list_v1(u(1)); RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\i supabase/pending-migrations/ROLLBACK_20270129004839_staff_fund_confirmation_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM public.staff_pt_wage_payments)<>1 OR (SELECT count(*) FROM private.pt_cash_source_v1)<>1
 OR (SELECT sum(amount) FROM private.pt_cash_source_v1 WHERE source='staff_fund')<>30000 THEN RAISE EXCEPTION 'conservation'; END IF;
END $$;
