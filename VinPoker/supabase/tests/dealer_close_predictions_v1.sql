-- Disposable DB. Before submitting the last Tracker hand with the break pending,
-- capture the three predicted ids for this table as test.prediction_ids (uuid[]).
-- Run after commit with test.close_session and test.prediction_ids set locally.
DO $test$
DECLARE
 s public.table_sessions%ROWTYPE;
 ids uuid[]:=current_setting('test.prediction_ids')::uuid[];
BEGIN
 SELECT * INTO STRICT s FROM public.table_sessions
 WHERE id=current_setting('test.close_session')::uuid AND closed_at IS NOT NULL;
 IF cardinality(ids) IS DISTINCT FROM 3 OR
    (SELECT count(*) FROM public.dealer_rotation_schedule
     WHERE club_id=s.club_id AND table_id=s.game_table_id AND id=ANY(ids)
       AND status='superseded')<>3
 THEN RAISE EXCEPTION 'stale_close_predictions'; END IF;
END $test$;
