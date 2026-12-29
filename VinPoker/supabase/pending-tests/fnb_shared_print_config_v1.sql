-- Isolated TEST only. psql -v owner_id=... -v cashier_id=... -v club_id=...
-- SQL role/claims regression, NOT a substitute for real GoTrue/PostgREST proof.
-- Fixture must contain a real owner + F&B cashier for this club. Always rolls back.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('test.fnb.owner', :'owner_id', true),set_config('test.fnb.cashier', :'cashier_id', true),set_config('test.fnb.club', :'club_id', true);
SELECT set_config('test.fnb.point','regression-'||gen_random_uuid()::text,true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.owner'),true);
DO $test$
DECLARE club uuid:=current_setting('test.fnb.club')::uuid;actor uuid:=current_setting('test.fnb.owner')::uuid;
 point text:=current_setting('test.fnb.point');r jsonb;
 copies jsonb:='[{"number":1,"name":"Khách","destination":"Khách","printer_label":null}]';
BEGIN
 r:=public.fnb_get_print_config_v1(club,point,actor);ASSERT r->>'revision'='0' AND r->'copies'='[]';
 r:=public.fnb_save_print_config_v1(club,point,actor,0,copies);ASSERT r->>'ok'='true' AND r->>'revision'='1';
 r:=public.fnb_save_print_config_v1(club,point,actor,0,copies);ASSERT r->>'error'='FNB_PRINT_CONFIG_REVISION_CONFLICT';
 BEGIN PERFORM public.fnb_save_print_config_v1(club,point,actor,1,'[]');RAISE EXCEPTION 'expected invalid copies';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN PERFORM public.fnb_get_print_config_v1(club,point,current_setting('test.fnb.cashier')::uuid);RAISE EXCEPTION 'expected actor mismatch';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 ASSERT NOT has_function_privilege('anon','public.fnb_get_print_config_v1(uuid,text,uuid)','EXECUTE');
END $test$;
SELECT set_config('request.jwt.claim.sub',current_setting('test.fnb.cashier'),true);
DO $test$
DECLARE club uuid:=current_setting('test.fnb.club')::uuid;actor uuid:=current_setting('test.fnb.cashier')::uuid;point text:=current_setting('test.fnb.point');r jsonb;
BEGIN
 r:=public.fnb_get_print_config_v1(club,point,actor);ASSERT r->>'revision'='1' AND r->>'can_configure'='false';
 BEGIN PERFORM public.fnb_save_print_config_v1(club,point,actor,1,r->'copies');RAISE EXCEPTION 'expected owner only';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$
BEGIN
 ASSERT NOT has_function_privilege('authenticated','floor_private.fnb_print_copies_valid_v1(jsonb)','EXECUTE');
 ASSERT(SELECT count(*) FROM floor_private.fnb_print_config_events_v1 WHERE club_id=current_setting('test.fnb.club')::uuid AND point=current_setting('test.fnb.point'))=1;
 BEGIN DELETE FROM floor_private.fnb_print_config_events_v1 WHERE club_id=current_setting('test.fnb.club')::uuid AND point=current_setting('test.fnb.point');RAISE EXCEPTION 'expected immutable history';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;END;
END $test$;
ROLLBACK;
