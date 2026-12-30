-- Disposable DB, service role, rollback after each call. Capture the three live
-- slot ids as test.prediction_ids (uuid[]) and the session as test.close_session.
-- Run once while Tracker holds the session before commit and once after commit.
-- The first call must return while Tracker still holds its lock.
SET LOCAL lock_timeout='750ms';
DO $test$
DECLARE
 s public.table_sessions%ROWTYPE;
 ids uuid[]:=current_setting('test.prediction_ids')::uuid[];
 slots jsonb;
 receipt jsonb;
BEGIN
 SELECT * INTO STRICT s FROM public.table_sessions
 WHERE id=current_setting('test.close_session')::uuid;
 SELECT jsonb_agg(to_jsonb(r) ORDER BY r.slot_index) INTO slots
 FROM public.dealer_rotation_schedule r
 WHERE r.club_id=s.club_id AND r.table_id=s.game_table_id AND r.id=ANY(ids)
   AND CASE WHEN s.closed_at IS NULL THEN r.status IN ('predicted','announced')
            ELSE r.status='cancelled' END;
 IF cardinality(ids) IS DISTINCT FROM 3 OR jsonb_array_length(slots) IS DISTINCT FROM 3
 THEN RAISE EXCEPTION 'unexpected_close_schedule'; END IF;
 receipt:=public.upsert_rotation_plan(s.club_id,gen_random_uuid(),slots,ARRAY[s.game_table_id]);
 IF receipt->>'outcome' IS DISTINCT FROM 'ok'
    OR receipt->'rejected_table_ids' IS DISTINCT FROM jsonb_build_array(s.game_table_id)
 THEN RAISE EXCEPTION 'busy_or_closed_session_not_rejected'; END IF;
END $test$;
