-- Synthetic local test only. Start in a fresh empty database, then load 305 (including payment),
-- 4836 delegation table + payroll_can + set_payroll_delegate, 306, 308 and 4870.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'vinpoker_ops_129_month262' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR to_regnamespace('auth') IS NOT NULL OR to_regnamespace('net') IS NOT NULL THEN RAISE EXCEPTION 'fresh local database only'; END IF;
END $$;
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA floor_private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE TABLE public.clubs(id uuid PRIMARY KEY,owner_id uuid);
CREATE TABLE public.club_accountants(id uuid PRIMARY KEY,club_id uuid,user_id uuid);
CREATE TABLE public.staff_salary_periods(club_id uuid,period_year int,period_month int,status text,
 prepared_by uuid,prepared_at timestamptz,submitted_by uuid,submitted_at timestamptz,note text,approved_by uuid,
 approved_at timestamptz,updated_at timestamptz,rejected_by uuid,rejected_at timestamptz,rejected_reason text,
 PRIMARY KEY(club_id,period_year,period_month));
CREATE TABLE public.staff_salary_runs(id uuid PRIMARY KEY,club_id uuid,period_year int,period_month int,status text,
 employment_type text,locked_by uuid,paid_at timestamptz,paid_by uuid,payment_method text,payment_reference text,net_vnd bigint);
-- Simulate the old broad operator gate to demonstrate the need for action-specific checks.
CREATE FUNCTION public._staff_salary_authorised(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TYPE public.app_role AS ENUM ('super_admin');
CREATE FUNCTION public.has_role(uuid,app_role) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_club_owner(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT FROM clubs WHERE owner_id=$1 AND id=$2) $$;
COMMIT;
