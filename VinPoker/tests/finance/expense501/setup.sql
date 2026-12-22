do $$ begin
 assert current_database()='expense501_ci' and current_setting('server_version_num')::int / 10000=17;
 assert current_setting('plpgsql.check_asserts')='on';
end $$;
create role authenticated;
create role service_role;
create schema auth;
create type app_role as enum ('super_admin','club_admin');
create type expense_category as enum ('other');
create function auth.uid() returns uuid language sql as $$
 select md5(current_setting('test.actor',true))::uuid
$$;
create function has_role(uuid,app_role) returns boolean language sql as 'select false';
create table clubs(id uuid,owner_id uuid);
insert into clubs values(md5('club')::uuid,md5('owner')::uuid);
create table club_cashiers(club_id uuid,user_id uuid);
insert into club_cashiers values(md5('club')::uuid,md5('cashier')::uuid);
create table tournaments(id uuid,club_id uuid);
insert into tournaments values(md5('tour')::uuid,md5('club')::uuid),(md5('bad')::uuid,md5('foreign')::uuid);
create table tournament_series as table tournaments;
create table club_expenses(id uuid primary key default gen_random_uuid(),club_id uuid,category expense_category,
 amount_vnd bigint,description text,incurred_at timestamptz,tournament_id uuid,series_id uuid,
 payment_status text,payment_source text,entered_by uuid,attachment_url text,adjusts_id uuid,idempotency_key text);
create unique index uq_club_expenses_idem on club_expenses(club_id,idempotency_key) where idempotency_key is not null;
insert into club_expenses(id,club_id) values(md5('bad')::uuid,md5('foreign')::uuid);
do $install$ begin
 execute replace($src$
-- predecessor
$src$,chr(10),chr(13)||chr(10));
end $install$;
revoke all on function record_club_expense from public;
grant execute on function record_club_expense to authenticated,service_role;
create table original as select proowner,proacl from pg_proc where oid='record_club_expense'::regproc;
create function intent(amount bigint default 10001, tour text default 'tour', series text default 'tour',
 adjustment text default null) returns jsonb language sql as $$
 select record_club_expense(md5('club')::uuid,'other',amount,'2026-12-22 01:00+00',
 p_tournament_id=>md5(tour)::uuid,p_series_id=>md5(series)::uuid,p_adjusts_id=>md5(adjustment)::uuid,
 p_idempotency_key=>' same-key ')
$$;
create table club_accountants(club_id uuid,user_id uuid);
insert into club_accountants values(md5('foreign')::uuid,md5('staff')::uuid);
create or replace function public.is_club_accountant(p_uid uuid, p_club_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.club_accountants ca where ca.club_id = p_club_id and ca.user_id = p_uid
  );
$$;
