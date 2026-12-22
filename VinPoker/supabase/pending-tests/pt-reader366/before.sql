create function receipt() returns jsonb language sql as $$
 select get_part_time_payroll_statement_status_v1(md5('club')::uuid,md5('dealer')::uuid,md5('req')::uuid)
$$;
create table pre366 as select receipt() original;
grant select on pre366 to authenticated;
do $$ begin
 assert (select md5(pg_get_functiondef('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)'::regprocedure)))='c514e8541d391590617736b17924d195';
 assert receipt()->>'net_amount_vnd'='10001';
end $$;
