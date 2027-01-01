-- Isolated TEST only. Requires an owner session and one enabled reception account.
-- Supply club_id, owner_id, session_id, recipient_id and revision via psql.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('request.jwt.claim.sub', :'owner_id', true),
       set_config('request.jwt.claims',jsonb_build_object('sub', :'owner_id','role','authenticated',
          'session_id', :'session_id','exp',extract(epoch FROM now())+600)::text,true),
       set_config('test.club', :'club_id',true),set_config('test.recipient', :'recipient_id',true),
       set_config('test.revision', :'revision',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  c uuid:=current_setting('test.club')::uuid;
  r uuid:=current_setting('test.recipient')::uuid;
  rev integer:=current_setting('test.revision')::integer;
  t timestamptz:=date_trunc('minute',clock_timestamp())+interval '1 day';
  k uuid:=gen_random_uuid();
  first_result jsonb;
  retry jsonb;
BEGIN
  first_result:=public.send_reception_shift_notice_v1(c,r,rev,t,k);
  retry:=public.send_reception_shift_notice_v1(c,r,rev,t,k);
  ASSERT first_result->>'replayed'='false' AND retry->>'replayed'='true';
  ASSERT first_result->>'notification_id'=retry->>'notification_id';
  ASSERT first_result->>'recipient_id'=r::text AND first_result->>'club_id'=c::text;
  ASSERT NOT has_function_privilege('anon','public.send_reception_shift_notice_v1(uuid,uuid,integer,timestamptz,uuid)','EXECUTE');
  ASSERT NOT has_table_privilege('authenticated','private.reception_shift_notices_v1','SELECT');
  BEGIN
    PERFORM public.send_reception_shift_notice_v1(c,r,rev,t,gen_random_uuid());
    RAISE EXCEPTION 'duplicate shift accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.send_reception_shift_notice_v1(c,r,rev,t+interval '1 hour',k);
    RAISE EXCEPTION 'request changed';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.send_reception_shift_notice_v1(c,r,rev+1,t,k);
    RAISE EXCEPTION 'wrong revision';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN
    PERFORM public.send_reception_shift_notice_v1(gen_random_uuid(),r,rev,t,k);
    RAISE EXCEPTION 'wrong club';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.send_reception_shift_notice_v1(c,r,rev,'infinity',k);
    RAISE EXCEPTION 'non-finite time';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
RESET ROLE;
UPDATE public.club_reception_staff SET enabled=false
 WHERE club_id=:'club_id' AND user_id=:'recipient_id';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
  PERFORM public.send_reception_shift_notice_v1(current_setting('test.club')::uuid,
    current_setting('test.recipient')::uuid,current_setting('test.revision')::integer,
    date_trunc('minute',now()),gen_random_uuid());
  RAISE EXCEPTION 'disabled recipient';
EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END $test$;
ROLLBACK;
