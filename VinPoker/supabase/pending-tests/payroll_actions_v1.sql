\set ON_ERROR_STOP on
-- Empty local DB only. Isolated fixture for wrapper contracts, not the hosted settlement engine.
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('test.actor')::uuid$$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE TABLE public.clubs(id uuid PRIMARY KEY,owner_id uuid);
CREATE TABLE public.club_accountants(id uuid PRIMARY KEY,club_id uuid,user_id uuid);
CREATE TABLE public.profiles(user_id uuid,display_name text);
CREATE TABLE public.payroll_periods(id uuid PRIMARY KEY,club_id uuid,status text,calculated_by uuid,submitted_by uuid);
INSERT INTO public.clubs VALUES(u(1),u(11)),(u(2),u(12));
INSERT INTO public.club_accountants VALUES(u(21),u(1),u(31)),(u(22),u(1),u(32));
INSERT INTO public.payroll_periods VALUES(u(41),u(1),'draft',u(31),null),(u(42),u(2),'submitted',u(12),u(12));
CREATE FUNCTION public.payroll_club_scope_v1(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT FROM public.clubs WHERE id=$1 AND owner_id=auth.uid()) $$;
CREATE FUNCTION public.assert_payroll_actor(uuid) RETURNS uuid LANGUAGE plpgsql AS $$BEGIN RAISE insufficient_privilege; END$$;
CREATE FUNCTION public.transition_payroll_status(uuid,text,text,uuid,text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.payroll_periods SET status=$3,submitted_by=CASE WHEN $3='submitted' THEN $4 ELSE submitted_by END WHERE id=$1 AND status=$2;
 RETURN FOUND;
END $$;
CREATE FUNCTION public.prepare_payroll_payment(uuid,uuid,text,text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN UPDATE public.payroll_periods SET status='payment_prepared' WHERE id=$1 AND status='locked'; IF FOUND THEN RETURN $1; END IF; RAISE invalid_parameter_value; END $$;
CREATE FUNCTION public.mark_payroll_paid(uuid,uuid,text,timestamptz,text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN UPDATE public.payroll_periods SET status='paid' WHERE id=$1 AND status='payment_prepared'; RETURN FOUND; END $$;
CREATE FUNCTION public.reconcile_payroll_payment(uuid,uuid,text,text) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
REVOKE EXECUTE ON FUNCTION public.transition_payroll_status(uuid,text,text,uuid,text), public.prepare_payroll_payment(uuid,uuid,text,text),
 public.mark_payroll_paid(uuid,uuid,text,timestamptz,text), public.reconcile_payroll_payment(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
-- Insert source wrappers from 20261235000000 using the fixture runner.
\ir payroll_wrapper_fixture.sql
\ir ../pending-migrations/20270129004836_payroll_actions_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000031';
SELECT public.transition_payroll_status_secure(u(41),'draft','submitted');
DO $$ BEGIN
 BEGIN PERFORM public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',true); RAISE EXCEPTION 'self grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'approve',true);
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'void',true);
DO $$ BEGIN
 IF jsonb_array_length(public.payroll_actions_v1(u(1))->'accounts')<>2 THEN RAISE EXCEPTION 'owner roster'; END IF;
END $$;
SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'approve',true);
SET test.actor='00000000-0000-4000-8000-000000000031';
DO $$ BEGIN
 IF public.payroll_actions_v1(u(1),u(41))->>'approve' IS DISTINCT FROM 'false'
 OR public.payroll_actions_v1(u(1),u(41))->>'void' IS DISTINCT FROM 'true'
 OR public.payroll_actions_v1(u(1),u(41))->>'pay' IS DISTINCT FROM 'false'
 OR jsonb_array_length(public.payroll_actions_v1(u(1))->'accounts')<>0 THEN RAISE EXCEPTION 'scope'; END IF;
 BEGIN PERFORM public.transition_payroll_status_secure(u(41),'submitted','approved'); RAISE EXCEPTION 'self approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.transition_payroll_status_secure(u(42),'submitted','approved'); RAISE EXCEPTION 'cross club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000032';
DO $$ BEGIN
 IF public.payroll_actions_v1(u(1),u(41))->>'approve' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'reviewer'; END IF;
 BEGIN PERFORM public.transition_payroll_status_secure(u(41),NULL,'approved'); RAISE EXCEPTION 'null transition'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT public.transition_payroll_status_secure(u(41),'submitted','approved');
SELECT public.transition_payroll_status_secure(u(41),'approved','locked');
DO $$ BEGIN
 BEGIN PERFORM public.prepare_payroll_payment_secure(u(41),'cash'); RAISE EXCEPTION 'approve implies pay'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'pay',true);
SET test.actor='00000000-0000-4000-8000-000000000032';
SELECT public.prepare_payroll_payment_secure(u(41),'cash');
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'pay',false);
SET test.actor='00000000-0000-4000-8000-000000000032';
DO $$ BEGIN
 BEGIN PERFORM public.mark_payroll_paid_secure(u(41),'TEST'); RAISE EXCEPTION 'revoked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.mark_payroll_paid_secure(u(41),'TEST');
RESET ROLE;
DO $$ BEGIN IF (SELECT status FROM public.payroll_periods WHERE id=u(41))<>'paid' THEN RAISE EXCEPTION 'state'; END IF; END $$;
\ir ../pending-migrations/ROLLBACK_20270129004836_payroll_actions_v1.sql
