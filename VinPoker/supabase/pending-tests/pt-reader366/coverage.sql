create table baseline as select receipt() original;
grant select on baseline to authenticated;
do $$ begin
 assert receipt() = (select original from pre366) ||
  (select jsonb_build_object('covered_from',covered_from,'covered_to',covered_to) from dealer_pt_wage_settlements);
end $$;
begin;
do $$ declare mutation text; begin
 foreach mutation in array array['covered_to=null','covered_from=null','covered_from=covered_to+interval ''1 second''','amount_vnd=0'] loop
  begin
   execute 'update dealer_pt_wage_settlements set '||mutation;
   perform receipt();
   raise exception 'invalid coverage accepted %',mutation;
  exception when sqlstate '55000' then assert sqlerrm='PT_STATEMENT_COVERAGE_UNVERIFIED'; end;
 end loop;
end $$;
rollback;
