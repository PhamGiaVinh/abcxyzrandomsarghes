-- Logical stale intent is HTTP409, never a retryable engine serialization error.
-- Isolated TEST qualification only; no production apply approved.
-- Rollback: keep immutable hand/action history; a forward recovery must retain
-- non-retrying conflicts. Never restore data or re-enable infinite retries.
BEGIN;
DO $logical_conflicts$
DECLARE target record;definition text;
BEGIN
  FOR target IN SELECT * FROM(VALUES
    ('online_tournament_private.assert_physical_table_v1(uuid)','cbd5d0d7accc447b0620d079ba75c42c',2),
    ('online_tournament_private.assert_runner_v1(uuid,uuid,uuid,bigint,bigint,bigint)','9c8d21643594cba9e23569f17ae0d951',2),
    ('online_tournament_private.assert_start_lineage_v2(jsonb,jsonb,jsonb)','852770c9dcdefda8d1885528c751cf8e',1),
    ('online_tournament_private.open_round_v1(uuid,uuid,bigint,bigint,uuid)','7f15660f2c90d4fb5f7f1d786878085b',2),
    ('online_tournament_private.review_round_v1(uuid,uuid,bigint,bigint)','0e2aaad554c93372156f7cd710c53b80',3),
    ('public.op_tournament_action_context_v1(uuid,uuid,jsonb)','b9aec907ca3e8673218265f9a21ea599',2),
    ('public.op_tournament_claim_runner_v1(uuid,uuid,bigint,bigint,bigint,text,uuid)','1126f5202943e3e80208236d026cb864',3),
    ('public.op_tournament_confirm_blind_placement_v1(uuid,bigint,bigint,bigint,bigint,integer,text,uuid)','9606fe4857b4231bde36847c7fde9c8b',2),
    ('public.op_tournament_lock_result_v1(uuid,uuid,bigint,jsonb,text,uuid)','5437a16f8ddbf093094f7b511c6b64b2',1),
    ('public.op_tournament_move_entry_v1(uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,bigint,text,uuid)','b295492eb05aa6627f028cdea07775bb',4),
    ('public.op_tournament_request_result_correction_v1(uuid,bigint,jsonb,text,uuid)','f3fc2874214ec7c407670c19398758bc',1),
    ('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)','e8c31de978c76390a79bfcfb519650bd',3),
    ('public.op_tournament_submit_action_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,integer,text)','f17be0184608924c378b60ce7fff2da6',2)
  )p(signature,expected_digest,expected_count)LOOP
    IF to_regprocedure(target.signature)IS NULL THEN RAISE EXCEPTION 'tournament_http_conflict_parent_missing: %',target.signature;END IF;
    definition:=pg_get_functiondef(to_regprocedure(target.signature));
    IF md5(definition)IS DISTINCT FROM target.expected_digest THEN
      RAISE EXCEPTION 'tournament_http_conflict_parent_source_drift: %',target.signature;END IF;
    IF regexp_count(definition,$code$ERRCODE[[:space:]]*=[[:space:]]*'40001'$code$)<>target.expected_count
      OR regexp_count(definition,$code$'40001'$code$)<>target.expected_count THEN
      RAISE EXCEPTION 'tournament_http_conflict_literal_scope_drift: %',target.signature;END IF;
    EXECUTE replace(definition,quote_literal('40001'),quote_literal('PT409'));
  END LOOP;
END $logical_conflicts$;
COMMIT;
