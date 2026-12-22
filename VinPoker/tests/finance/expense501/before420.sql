alter table club_expenses add created_at timestamptz default now();
alter table club_expenses enable row level security;
grant usage on schema auth to authenticated;
grant select on clubs,club_cashiers,club_expenses to authenticated;
insert into club_accountants values(md5('club')::uuid,md5('accountant')::uuid);
create or replace function has_role(uuid,app_role) returns boolean language sql as $$
 select $1=md5('outsider')::uuid and $2='club_admin'
$$;
do $install$ begin
 execute replace($src$
-- previous reader
$src$,chr(10),chr(13)||chr(10));
end $install$;
revoke all on function get_club_expenses from public;
grant execute on function get_club_expenses to authenticated,service_role;
create policy club_expenses_select_accountant on club_expenses for select to authenticated
 using (is_club_accountant(auth.uid(),club_id));
create policy club_expenses_select_operator on club_expenses for select to authenticated using (
 has_role(auth.uid(),'super_admin'::app_role) or has_role(auth.uid(),'club_admin'::app_role)
 or exists(select 1 from clubs c where c.id=club_expenses.club_id and c.owner_id=auth.uid())
 or exists(select 1 from club_cashiers cc where cc.club_id=club_expenses.club_id and cc.user_id=auth.uid()));
select polname,md5(pg_get_expr(polqual,polrelid)) from pg_policy
 where polrelid='club_expenses'::regclass order by polname;
