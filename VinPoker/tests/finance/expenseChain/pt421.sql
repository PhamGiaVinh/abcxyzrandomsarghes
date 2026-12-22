-- Only in the disposable drawer fixture. Keep the committed PT and expense rows.
create table dealer_payroll_statements(
 id uuid primary key, club_id uuid, dealer_id uuid, statement_kind text, state text,
 source_snapshot jsonb, pt_wage_payment_id uuid references dealer_pt_wage_payments(id));
create table dealer_pt_wage_settlements(
 id uuid primary key default gen_random_uuid(), statement_id uuid unique references dealer_payroll_statements(id),
 club_id uuid, dealer_id uuid, status text, payment_id uuid references dealer_pt_wage_payments(id),
 amount_vnd bigint, minutes_reserved integer, hourly_rate_vnd_snapshot bigint, covered_from timestamptz,
 covered_to timestamptz, accrual_policy_snapshot jsonb);
alter table dealer_pt_wage_payments add dealer_id uuid, add minutes_paid integer,
 add hourly_rate_vnd_snapshot bigint, add covered_from timestamptz, add covered_to timestamptz,
 add paid_at timestamptz, add created_by uuid, add payment_reference text, add idempotency_key text,
 add note text, add accrual_policy_snapshot jsonb, add statement_id uuid references dealer_payroll_statements(id),
 add unique(dealer_id,idempotency_key);
create table payroll_audit_log(table_name text,record_id uuid,club_id uuid,action text,new_values jsonb,
 changed_by uuid,reason text);
create table dealer_payroll(period_id uuid,club_id uuid,dealer_id uuid,employment_type text,status text);
create table payroll_periods(id uuid,club_id uuid,period_start date,period_end date);

insert into dealer_payroll_statements
 select md5('statement')::uuid,club_id,md5('dealer')::uuid,'part_time_settlement','finalized','{}',null
 from cashier_tour_settings;
insert into dealer_pt_wage_settlements(statement_id,club_id,dealer_id,status,amount_vnd,minutes_reserved,
 hourly_rate_vnd_snapshot,covered_from,covered_to,accrual_policy_snapshot)
 select id,club_id,dealer_id,'finalized',9998,60,9998,'2026-12-21 10:00+00','2026-12-21 11:00+00','{}'
 from dealer_payroll_statements;
insert into dealer_pt_wage_payments(dealer_id,club_id,amount_vnd,payment_method,idempotency_key)
 select dealer_id,club_id,9998,'bank','legacy' from dealer_payroll_statements;

drop function public._assert_dealer_payroll_statement_actor(uuid);
do $install$ begin
 execute replace($src$
-- actor421
$src$,chr(10),chr(13)||chr(10));
end $install$;
revoke all on function _assert_dealer_payroll_statement_actor from public;
grant execute on function _assert_dealer_payroll_statement_actor to service_role;
-- overlap421
revoke all on function floor_private.assert_pt_no_monthly_overlap_v1 from public;
-- payment317
revoke all on function pay_finalized_part_time_payroll_statement from public;
grant execute on function pay_finalized_part_time_payroll_statement to authenticated,service_role;
