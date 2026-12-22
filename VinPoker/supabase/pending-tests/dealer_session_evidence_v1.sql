-- Disposable PG17 only. Requires 017,019,022,102 and pending dealer_session_evidence_v1.
BEGIN;
DO $test$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_table_privilege(r,'floor_private.dealer_session_evidence_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_function_privilege(r,'floor_private.record_dealer_session_evidence_v1()','EXECUTE')
  THEN RAISE EXCEPTION 'unexpected evidence access for %',r; END IF;
 END LOOP;
END $test$;
insert into auth.users(id) select md5(x)::uuid from unnest(array['actor','outsider','owner']) x;
insert into clubs(id,owner_id,name,region,status) values(md5('club')::uuid,md5('owner')::uuid,'TEST421','hanoi','approved');
insert into dealers(id,club_id,full_name,employment_type,hourly_rate_vnd) values(md5('dealer')::uuid,md5('club')::uuid,'TEST421','part_time',9998);
insert into tournaments(id,club_id,name,status,live_status,start_time) values(md5('tour')::uuid,md5('club')::uuid,'TEST2970','live','registering','2026-12-21 09:00+00');
insert into game_tables(id,club_id,operational_status,table_number,table_name) values(md5('table')::uuid,md5('club')::uuid,'available',17,'TEST2970');
insert into table_sessions(id,club_id,game_table_id,tournament_id,session_type,opened_at,closed_at) values(md5('session')::uuid,md5('club')::uuid,md5('table')::uuid,md5('tour')::uuid,'tournament','2026-12-21 09:00+00',null);
insert into dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time) values(md5('att')::uuid,md5('dealer')::uuid,current_date,'checked_in','available',now()-interval '1 hour');
insert into tournament_tables(tournament_id,table_number,table_id,game_table_id,table_session_id,status) values(md5('tour')::uuid,17,md5('table')::uuid,md5('table')::uuid,md5('session')::uuid,'active');
set local role service_role;
set local request.jwt.claim.role='service_role';
select set_config('request.headers',jsonb_build_object('x-vinpoker-dealer-intent','manual','x-vinpoker-dealer-actor',md5('owner')::uuid)::text,true) is not null;
select worker_assign_dealer_to_session_v1(md5('club')::uuid,md5('table')::uuid,md5('session')::uuid,md5('att')::uuid,now()+interval '30 minutes','TEST2972');
select worker_assign_dealer_to_session_v1(md5('club')::uuid,md5('table')::uuid,md5('session')::uuid,md5('att')::uuid,now()+interval '30 minutes','TEST2972');
select worker_read_initial_assignment_receipt_v1('TEST2972',md5('club')::uuid,md5('table')::uuid,md5('session')::uuid,md5('dealer')::uuid);
select release_dealer_assignments(p_attendance_id=>md5('att')::uuid,p_released_at=>now(),p_reason=>'checkout');
RESET ROLE;
do $$
declare a public.dealer_assignments%rowtype;
begin
 select * into strict a from public.dealer_assignments where idempotency_key='TEST2972';
 if a.status<>'completed' or a.version<>1 then raise exception 'unexpected assignment';end if;
 if (select count(*) from floor_private.dealer_session_evidence_v1 where assignment_id=a.id and dealer_id=a.dealer_id and table_session_id=a.table_session_id and club_id=a.club_id and tournament_id=md5('tour')::uuid and table_id=a.table_id and attendance_id=a.attendance_id)<>2 then raise exception 'missing assignment evidence';end if;
end $$;

ROLLBACK;
