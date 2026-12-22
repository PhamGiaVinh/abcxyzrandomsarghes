-- Disposable empty PG17 only. Requires worker 022/102, 374 and both pending evidence migrations.
begin;
insert into auth.users(id) select md5(x)::uuid from unnest(array['actor','outsider','owner']) x;
insert into clubs(id,owner_id,name,region,status) values(md5('club')::uuid,md5('owner')::uuid,'TEST421','hanoi','approved');
insert into dealers(id,club_id,full_name,employment_type,hourly_rate_vnd) values(md5('dealer')::uuid,md5('club')::uuid,'TEST421','part_time',9998);
insert into tournaments(id,club_id,name,status,live_status,start_time) values(md5('tour')::uuid,md5('club')::uuid,'TEST2970','live','registering',now()-interval '3 hours');
insert into game_tables(id,club_id,operational_status,table_number,table_name) values(md5('table')::uuid,md5('club')::uuid,'available',17,'TEST2970');
insert into table_sessions(id,club_id,game_table_id,tournament_id,session_type,opened_at,closed_at) values(md5('session')::uuid,md5('club')::uuid,md5('table')::uuid,md5('tour')::uuid,'tournament',now()-interval '3 hours',null);
insert into dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time) values(md5('att')::uuid,md5('dealer')::uuid,current_date,'checked_in','available',now()-interval '2 hours');
commit;





insert into tournament_tables(tournament_id,table_number,table_id,game_table_id,table_session_id,status) values(md5('tour')::uuid,17,md5('table')::uuid,md5('table')::uuid,md5('session')::uuid,'active');
select availability_status from floor_private.club_operational_inventory(md5('club')::uuid);
begin;
set local role service_role;
set local request.jwt.claim.role='service_role';
select set_config('request.headers',jsonb_build_object('x-vinpoker-dealer-intent','manual','x-vinpoker-dealer-actor',md5('owner')::uuid)::text,true) is not null;
select worker_assign_dealer_to_session_v1(md5('club')::uuid,md5('table')::uuid,md5('session')::uuid,md5('att')::uuid,now()+interval '30 minutes','TEST2972');
commit;
begin;
set local role service_role;
set local request.jwt.claim.role='service_role';
select worker_read_initial_assignment_receipt_v1('TEST2972',md5('club')::uuid,md5('table')::uuid,md5('session')::uuid,md5('dealer')::uuid);
select release_dealer_assignments(p_attendance_id=>md5('att')::uuid,p_released_at=>now(),p_reason=>'checkout');
commit;
-- TEST only, fresh disposable worker fixture from dealer_session_evidence_v1.
-- Run after committed release, with check-in at least two hours before entry.
BEGIN;
UPDATE public.dealer_attendance SET status='checked_out',check_out_time=now()
 WHERE id=md5('att')::uuid;
create temp view test74 as select jsonb_build_object('kind','dealer_pt_payment','_audit_trusted',true,'dealer_id',md5('dealer')::uuid,'club_id',md5('club')::uuid,'minutes_paid',60,'policy',jsonb_build_object('rate_segments',jsonb_build_array(jsonb_build_object('attendance_id',md5('att')::uuid,'segment_start',a.assigned_at-interval '1 hour','segment_end',a.released_at,'elapsed_seconds',extract(epoch from (a.released_at-a.assigned_at))+3600)))) src from public.dealer_assignments a where attendance_id=md5('att')::uuid;
DO $test$
DECLARE s jsonb; w jsonb;
BEGIN
 SELECT src INTO STRICT s FROM test74;
 w:=floor_private.wage_split_saved_pt_v1(s)->'weights';
 IF (w->1->>'tournament_id')::uuid IS DISTINCT FROM md5('tour')::uuid
 OR (w->1->>'seconds')::numeric<=0 OR (w->0->>'seconds')::numeric<>3600
 OR w->0->>'tournament_id' IS NOT NULL THEN RAISE EXCEPTION 'wrong split %',w; END IF;
 IF floor_private.wage_split_saved_pt_v1(s-'_audit_trusted')->>'reason'
 IS DISTINCT FROM 'server_audit_write_boundary_unverified' THEN RAISE EXCEPTION 'trust gate'; END IF;
 UPDATE public.dealer_assignments SET updated_at=clock_timestamp() WHERE attendance_id=md5('att')::uuid;
 IF EXISTS(SELECT FROM jsonb_array_elements(floor_private.wage_split_saved_pt_v1(s)->'weights') x
 WHERE x->>'tournament_id' IS NOT NULL) THEN RAISE EXCEPTION 'stale version'; END IF;
END $test$;
ROLLBACK;
BEGIN;
UPDATE public.dealer_attendance SET status='checked_out',check_out_time=now()
 WHERE id=md5('att')::uuid;
create temp view test74 as select jsonb_build_object('kind','dealer_pt_payment','_audit_trusted',true,'dealer_id',md5('dealer')::uuid,'club_id',md5('club')::uuid,'minutes_paid',60,'policy',jsonb_build_object('rate_segments',jsonb_build_array(jsonb_build_object('attendance_id',md5('att')::uuid,'segment_start',a.assigned_at-interval '1 hour','segment_end',a.released_at,'elapsed_seconds',extract(epoch from (a.released_at-a.assigned_at))+3600)))) src from public.dealer_assignments a where attendance_id=md5('att')::uuid;
CREATE FUNCTION pg_temp.reject_direct() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM test74, LATERAL jsonb_array_elements(
  floor_private.wage_split_saved_pt_v1(src)->'weights') x WHERE x->>'tournament_id' IS NOT NULL)
 THEN RAISE EXCEPTION 'invalid proof accepted'; END IF;
END $$;
SAVEPOINT original;
DELETE FROM floor_private.dealer_session_evidence_v1 WHERE event='completed' AND attendance_id=md5('att')::uuid;
SELECT pg_temp.reject_direct();
ROLLBACK TO original;
UPDATE floor_private.dealer_session_evidence_v1 SET tournament_id=md5('wrong')::uuid
 WHERE attendance_id=md5('att')::uuid;
SELECT pg_temp.reject_direct();
ROLLBACK TO original;
GRANT UPDATE(version) ON floor_private.dealer_session_evidence_v1 TO authenticated;
SELECT pg_temp.reject_direct();
ROLLBACK;
