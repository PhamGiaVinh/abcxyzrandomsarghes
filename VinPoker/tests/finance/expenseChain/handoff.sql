create temp table receipt_check as
 select p.id,p.club_id,p.cashier_shift_id,m.created_at from dealer_pt_wage_payments p
 join cashier_buyin_movements m on m.dealer_pt_wage_payment_id=p.id;
grant select on receipt_check to authenticated;
select club_id as club,cashier_shift_id as till from receipt_check \gset
set role authenticated;
select cashier_expense_source_status_v1(:'club') as initial_status \gset
reset role;
update cashier_tour_settings set expense_cash_source_enabled=true where club_id=:'club';
set role authenticated;
begin;
select record_cashier_club_expense_v1(md5('expense')::uuid,:'club',:'till','other',10001,
 '2026-12-22 01:00+00','test',md5('event')::uuid) as original \gset
commit;
select set_config('test.original',:'original',false) is not null;
select set_config('test.initial',:'initial_status',false) is not null;
do $$ declare
 proof jsonb:=current_setting('test.original')::jsonb;
 r record; report jsonb; summary jsonb; retry jsonb;
begin
 assert current_setting('plpgsql.check_asserts')='on';
 select * into strict r from receipt_check;
 assert current_setting('test.initial')::jsonb->'expense_cash_source_enabled'='false'::jsonb;
 assert cashier_expense_source_status_v1(r.club_id)->'expense_cash_source_enabled'='true'::jsonb;
 begin
  perform cashier_expense_source_status_v1(gen_random_uuid());
  raise exception 'foreign status leaked';
 exception when insufficient_privilege then assert sqlerrm='forbidden'; end;
 retry:=record_cashier_club_expense_v1(md5('expense')::uuid,r.club_id,r.cashier_shift_id,'other',10001,
  '2026-12-22 01:00+00','test',md5('event')::uuid);
 assert proof->'idempotent'='false'::jsonb and retry=proof||'{"idempotent":true}'::jsonb;
 report:=get_club_expenses(r.club_id,'2026-12-22 00:00+00','2026-12-23 00:00+00');
 assert report#>>'{rows,0,id}'=proof->>'expense_id' and report->>'total_vnd'='10001';
 assert report#>>'{rows,0,tournament_id}'=md5('event')::uuid::text;
 summary:=cashier_shift_summary_v1(r.cashier_shift_id);
 assert summary->>'expected_cash'='39998' and summary#>>'{totals,movement_count}'='2';
 assert summary#>>'{totals,dealer_pt_cash_out}'='50001' and summary#>>'{totals,club_expense_cash_out}'='10001';
 assert (select count(*)=1 from finance_expense_cash_receipts where request_id=md5('expense')::uuid
   and shift_id=r.cashier_shift_id and club_id=r.club_id and expense_id::text=proof->>'expense_id');
 raise notice 'PASS expense status, post-commit receipt, retry, report, PT and expense conservation';
end $$;
