-- New finalized obligation in the same club and till as the 421 tests.
create table dealers(id uuid primary key, club_id uuid, user_id uuid);
insert into dealers select gen_random_uuid(),club_id,gen_random_uuid() from cashier_tour_settings;
alter table dealer_payroll_statements add request_id uuid, add net_amount_vnd bigint,
 add statement_hash text, add finalized_at timestamptz;
insert into dealer_payroll_statements(id,club_id,dealer_id,statement_kind,state,source_snapshot,
 request_id,net_amount_vnd,statement_hash,finalized_at)
 select gen_random_uuid(),club_id,id,'part_time_settlement','finalized','{}',gen_random_uuid(),
 12345,repeat('b',64),now() from dealers;
insert into dealer_pt_wage_settlements(statement_id,club_id,dealer_id,status,amount_vnd,minutes_reserved,
 hourly_rate_vnd_snapshot,covered_from,covered_to,accrual_policy_snapshot)
 select id,club_id,dealer_id,'finalized',12345,60,12345,'2026-12-21 12:00+00','2026-12-21 13:00+00','{}'
 from dealer_payroll_statements where request_id is not null;

-- Test identities and empty accrual period. History comes from the real dealer reader.
create or replace function auth.uid() returns uuid language sql stable as $$
 select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
create function public._pt_wage_balance(uuid) returns jsonb language sql as $$
 select jsonb_build_object('dealer_id',id,'club_id',club_id,'employment_type','part_time',
 'hourly_rate_vnd',12345,'accrued_minutes',0,'balance_vnd',0,'current_shift_open',false)
 from dealers where id=$1
$$;
-- dealer reader
revoke all on function get_my_pt_wage from public;
grant execute on function get_my_pt_wage to authenticated;

create role pt_test_api login noinherit password 'local_fixture';
grant authenticated,anon to pt_test_api;
