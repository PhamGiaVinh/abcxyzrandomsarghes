do $$ begin
 assert exists(select from pg_proc p join original o using(proowner,proacl) where p.oid='record_club_expense'::regproc);
end $$;
set role authenticated;
set test.actor='staff';
do $$ begin
 begin perform intent(); raise exception 'unauthorized';
 exception when insufficient_privilege then assert sqlerrm='forbidden'; end;
 perform set_config('test.actor','owner',true);
 for i in 1..4 loop
  begin
   case i
    when 1 then perform intent(tour=>'bad');
    when 2 then perform intent(series=>'bad');
    when 3 then perform intent(adjustment=>'bad');
    when 4 then perform intent(tour=>'missing');
   end case;
   raise exception 'invalid reference accepted';
  exception when insufficient_privilege then assert sqlerrm='expense_reference_scope_invalid'; end;
 end loop;
end $$;
