-- Isolated TEST only. Existing real fixture: owner_id/cashier_id/club_id/order_id.
-- SQL role/claims contract regression, separately labeled from real Auth/API proof.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('test.fnb.owner',:'owner_id',true),set_config('test.fnb.cashier',:'cashier_id',true),set_config('test.fnb.club',:'club_id',true),set_config('test.fnb.order',:'order_id',true),set_config('test.fnb.point','job-regression-'||gen_random_uuid()::text,true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.owner'),true);
DO $test$
DECLARE r jsonb;
BEGIN
 r:=public.fnb_save_print_config_v1(current_setting('test.fnb.club')::uuid,current_setting('test.fnb.point'),current_setting('test.fnb.owner')::uuid,0,
  '[{"number":1,"name":"Khách","destination":"Khách","printer_label":null},{"number":2,"name":"Quầy","destination":"Quầy","printer_label":null}]');
 ASSERT r->>'ok'='true';
END $test$;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.cashier'),true);
DO $test$
DECLARE club uuid:=current_setting('test.fnb.club')::uuid;actor uuid:=current_setting('test.fnb.cashier')::uuid;order_id uuid:=current_setting('test.fnb.order')::uuid;
 point text:=current_setting('test.fnb.point');request uuid:=gen_random_uuid();job uuid;r jsonb;other jsonb;
BEGIN
 r:=public.fnb_create_print_job_v1(club,order_id,point,actor,request,1,ARRAY[1],NULL);job:=(r->'job'->>'id')::uuid;
 ASSERT r->>'replayed'='false';
 other:=public.fnb_create_print_job_v1(club,order_id,point,actor,request,1,ARRAY[1],NULL);ASSERT(other->'job'->>'id')::uuid=job AND other->>'replayed'='true';
 ASSERT public.fnb_get_print_job_v1(club,request,actor)->'events'='[]'::jsonb;
 BEGIN PERFORM public.fnb_create_print_job_v1(club,order_id,point,actor,gen_random_uuid(),1,ARRAY[2],job);RAISE EXCEPTION 'expected original selection mismatch';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 r:=public.fnb_claim_print_dispatch_v1(club,job,actor);ASSERT r->>'dispatch_granted'='true';
 r:=public.fnb_claim_print_dispatch_v1(club,job,actor);ASSERT r->>'dispatch_granted'='false';
 BEGIN PERFORM public.fnb_record_print_observation_v1(club,job,actor,gen_random_uuid(),'paper_confirmed',1,NULL);RAISE EXCEPTION 'expected browser event prerequisite';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 r:=public.fnb_record_print_observation_v1(club,job,actor,gen_random_uuid(),'browser_dialog_opened',NULL,NULL);ASSERT r->'event'->>'event_type'='browser_dialog_opened';
 r:=public.fnb_record_print_observation_v1(club,job,actor,gen_random_uuid(),'paper_confirmed',1,NULL);ASSERT r->'event'->>'event_type'='paper_confirmed';
 ASSERT jsonb_array_length(public.fnb_get_print_job_v1(club,request,actor)->'events')=3;
 ASSERT NOT has_function_privilege('anon','public.fnb_get_print_job_v1(uuid,uuid,uuid)','EXECUTE');
END $test$;
RESET ROLE;
DO $test$
BEGIN
 ASSERT NOT has_table_privilege('authenticated','floor_private.fnb_print_jobs_v1','INSERT');
 BEGIN DELETE FROM floor_private.fnb_print_jobs_v1 WHERE point=current_setting('test.fnb.point');RAISE EXCEPTION 'expected immutable audit';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
END $test$;
ROLLBACK;
