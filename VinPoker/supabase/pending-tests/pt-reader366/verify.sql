set role authenticated;
do $$ begin
 assert receipt() = (select original from baseline) || '{"payment_method":"cash"}'::jsonb;
 perform set_config('test.actor','cashier',true);
 assert receipt()->>'payment_method'='cash';
 begin
  perform get_part_time_payroll_statement_status_v1(md5('other')::uuid,md5('dealer')::uuid);
  raise exception 'wrong tenant allowed';
 exception when insufficient_privilege then assert sqlerrm='PAYROLL_STATEMENT_FORBIDDEN'; end;
 perform set_config('test.actor','staff',true);
 begin
  perform receipt();
  raise exception 'unauthorized staff allowed';
 exception when insufficient_privilege then assert sqlerrm='PAYROLL_STATEMENT_FORBIDDEN'; end;
end $$;
set role anon;
do $$ begin
 begin perform receipt(); raise exception 'anon allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
begin;
set local test.actor='owner';
update dealer_pt_wage_payments set payment_method='bank';
do $$ declare mutation text; begin
 assert receipt()->>'payment_method'='bank';
 foreach mutation in array array['club_id=null','dealer_id=null','amount_vnd=10000','voided_at=now()',
   'statement_id=null','id=null','payment_method=''other'''] loop
  begin
   execute 'update dealer_pt_wage_payments set '||mutation;
   assert receipt()->'payment_method'='null'::jsonb, mutation;
   raise sqlstate 'Z0001';
  exception when sqlstate 'Z0001' then null; end;
 end loop;
 update dealer_pt_wage_settlements set payment_id=null;
 assert receipt()->'payment_method'='null'::jsonb;
end $$;
rollback;
