set role authenticated;
do $$ declare actor text; report jsonb; begin
 foreach actor in array array['owner','cashier','accountant'] loop
  perform set_config('test.actor',actor,true);
  report:=get_club_expenses(md5('club')::uuid,'2026-12-22 00:00+00','2026-12-23 00:00+00');
  assert report->>'total_vnd'='10001';
  assert report#>>'{rows,0,id}'=(select id::text from club_expenses);
  assert report#>>'{rows,0,tournament_id}'=md5('tour')::uuid::text;
  assert report#>>'{rows,0,entered_by}'=md5('owner')::uuid::text;
 end loop;
 perform set_config('test.actor','outsider',true);
 assert has_role(auth.uid(),'club_admin');
 assert not exists(select from club_expenses);
 begin
  perform intent();
  raise exception 'foreign admin wrote';
 exception when insufficient_privilege then assert sqlerrm='forbidden'; end;
 begin
  perform get_club_expenses(md5('club')::uuid,now()-interval '1 day',now());
  raise exception 'foreign admin read';
 exception when insufficient_privilege then assert sqlerrm='forbidden'; end;
end $$;
