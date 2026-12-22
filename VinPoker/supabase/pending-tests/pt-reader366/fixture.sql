do $$ begin
 assert current_database()='pt_reader_ci' and current_setting('server_version_num')::int / 10000=17;
 assert current_setting('plpgsql.check_asserts')='on';
end $$;
create role authenticated;
create role service_role;
create role anon;
create schema auth;
create type app_role as enum ('super_admin');
create function auth.uid() returns uuid language sql as $$
 select md5(coalesce(current_setting('test.actor',true),'owner'))::uuid
$$;
create function has_role(uuid,app_role) returns boolean language sql as 'select false';
create table clubs(id uuid,owner_id uuid);
insert into clubs values(md5('club')::uuid,md5('owner')::uuid);
create table club_cashiers(club_id uuid,user_id uuid);
insert into club_cashiers values(md5('club')::uuid,md5('cashier')::uuid);
create table dealers(id uuid,club_id uuid);
insert into dealers values(md5('dealer')::uuid,md5('club')::uuid);
create table dealer_payroll_statements(id uuid,club_id uuid,dealer_id uuid,request_id uuid,
 statement_kind text,state text,net_amount_vnd bigint,finalized_at timestamptz,pt_wage_payment_id uuid,statement_hash text);
insert into dealer_payroll_statements select md5('s')::uuid,club_id,id,md5('req')::uuid,
 'part_time_settlement','paid',10001,now(),md5('pay')::uuid,'test' from dealers;
create table dealer_pt_wage_settlements as select id statement_id,club_id,dealer_id,net_amount_vnd amount_vnd,
 now()-interval '1 hour' covered_from,now() covered_to,'paid'::text status,pt_wage_payment_id payment_id from dealer_payroll_statements;
create table dealer_pt_wage_payments as select payment_id id,statement_id,club_id,dealer_id,amount_vnd,
 'cash'::text payment_method,null::timestamptz voided_at from dealer_pt_wage_settlements;
do $install$ begin
 execute replace($src$
-- actor
$src$,chr(10),chr(13)||chr(10));
end $install$;
revoke all on function _assert_dealer_payroll_statement_actor(uuid) from public;
grant execute on function _assert_dealer_payroll_statement_actor(uuid) to service_role;
-- reader
revoke all on function get_part_time_payroll_statement_status_v1(uuid,uuid,uuid) from public;
grant execute on function get_part_time_payroll_statement_status_v1(uuid,uuid,uuid) to authenticated;
create function receipt() returns jsonb language sql as $$
 select get_part_time_payroll_statement_status_v1(md5('club')::uuid,md5('dealer')::uuid,md5('req')::uuid)
$$;
create table baseline as select receipt() original;
grant select on baseline to authenticated;
