do $$ declare r record; s jsonb; begin
 select * into strict r from dealer_payroll_statements;
 assert (select count(*)=1 from dealer_pt_wage_payments where statement_id=r.id);
 assert (select count(*)=1 from payroll_audit_log);
 assert exists(
  select from dealer_pt_wage_settlements w
  join dealer_pt_wage_payments p on p.id=w.payment_id and p.statement_id=w.statement_id
  join payroll_audit_log a on a.record_id=p.id and a.club_id=p.club_id
  join cashier_buyin_movements m on m.dealer_pt_wage_payment_id=p.id and m.shift_id=p.cashier_shift_id
  where w.statement_id=r.id and w.status='paid' and r.pt_wage_payment_id=p.id and w.club_id=r.club_id
   and p.club_id=r.club_id and m.club_id=r.club_id and p.dealer_id=r.dealer_id and w.dealer_id=r.dealer_id
   and p.amount_vnd=w.amount_vnd and m.amount=p.amount_vnd and p.amount_vnd=9998
   and p.paid_by=auth.uid() and a.changed_by=p.paid_by and a.new_values->>'statement_id'=r.id::text);
 select cashier_shift_summary_v1(id) into strict s from cashier_till_shifts;
 assert s->>'expected_cash'='30000' and s#>>'{totals,movement_count}'='3';
 assert s#>>'{totals,dealer_pt_cash_out}'='59999' and s#>>'{totals,club_expense_cash_out}'='10001';
 raise notice 'PASS 421 statement, settlement, payment, movement, audit and drawer after commit';
end $$;
