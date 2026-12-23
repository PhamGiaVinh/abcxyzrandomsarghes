-- Disposable PG17 only. Set test.tour, test.hand, test.tracker, test.floor,
-- test.other (Floor of a different club), test.game for one active locked hand.
BEGIN;
SET LOCAL statement_timeout = '10s';
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  tour uuid := current_setting('test.tour')::uuid;
  holder uuid := current_setting('test.tracker')::uuid;
  peer uuid := current_setting('test.floor')::uuid;
  outsider uuid := current_setting('test.other')::uuid;
  r jsonb;
  item jsonb;
  sig regprocedure := 'public.get_tracker_table_locks(uuid,uuid)'::regprocedure;
BEGIN
  IF has_function_privilege('anon',sig,'EXECUTE') OR has_function_privilege('service_role',sig,'EXECUTE')
    OR NOT has_function_privilege('authenticated',sig,'EXECUTE') THEN RAISE EXCEPTION 'reader_acl'; END IF;
  FOREACH peer IN ARRAY ARRAY[peer,holder,outsider] LOOP
    PERFORM set_config('request.jwt.claim.sub',peer::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',peer,'role','authenticated')::text,true);
    r := public.get_tracker_table_locks(tour,peer);
    IF peer = outsider THEN
      IF r IS DISTINCT FROM '{"ok":false,"error":"actor_not_authorized"}'::jsonb THEN RAISE EXCEPTION 'tenant_scope'; END IF;
    ELSE
      item := r->'locks'->0;
      IF (r->>'ok')::boolean IS NOT TRUE OR jsonb_array_length(r->'locks') IS DISTINCT FROM 1
        OR item->>'hand_id' IS DISTINCT FROM current_setting('test.hand')
        OR item->>'table_id' IS DISTINCT FROM current_setting('test.game')
        OR (item->>'is_self')::boolean IS DISTINCT FROM (peer=holder)
        OR (item->>'locked_by_user_id')::uuid IS DISTINCT FROM holder
        OR (item->>'is_stale')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'lock_binding'; END IF;
    END IF;
  END LOOP;
  IF public.get_tracker_table_locks(tour,holder) IS DISTINCT FROM '{"ok":false,"error":"actor_not_allowed"}'::jsonb
    OR public.get_tracker_table_locks(tour,NULL) IS DISTINCT FROM '{"ok":false,"error":"actor_not_allowed"}'::jsonb
  THEN RAISE EXCEPTION 'actor_binding'; END IF;
END $test$;
ROLLBACK;
