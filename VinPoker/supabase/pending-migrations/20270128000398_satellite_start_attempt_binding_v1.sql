-- Bind each Start intent to its first frozen member, including no-op aliases.
-- Owner-gated CRITICAL. Qualify on isolated TEST before any production apply.
-- Rollback: stop new consumers and retain immutable attempts/hands/receipts.
-- Never restore an older database over committed play.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
  FOR target IN SELECT * FROM(VALUES
    ('public.op_tournament_prepare_tick_v1(jsonb,uuid)','ce899479eaa030b67eb031e4de783a9f'),
    ('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)','7d458b7f74b985f82149dc207b2c9fcc'),
    ('public.op_tournament_runner_jobs_v1(integer)','df43175c7841cafe6cbc46efe2f7607c')
  )p(signature,digest)LOOP
    IF to_regprocedure(target.signature)IS NULL OR
      md5(pg_get_functiondef(to_regprocedure(target.signature)))IS DISTINCT FROM target.digest THEN
      RAISE EXCEPTION 'tournament_start_attempt_parent_drift: %',target.signature;
    END IF;
  END LOOP;
END $parents$;

CREATE TABLE online_tournament_private.start_attempts_v1(
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL,
  online_table_id uuid NOT NULL,
  round_no bigint NOT NULL CHECK(round_no>0),
  runtime_epoch bigint NOT NULL CHECK(runtime_epoch>0),
  table_epoch bigint NOT NULL CHECK(table_epoch>0),
  expected_hand_no bigint NOT NULL CHECK(expected_hand_no>0),
  starting_seats_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,request_id),
  FOREIGN KEY(tournament_id,round_no,online_table_id)
    REFERENCES online_tournament_private.round_tables_v1(tournament_id,round_no,online_table_id)
);
ALTER TABLE online_tournament_private.start_attempts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE online_tournament_private.start_attempts_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER start_attempts_freeze_v1 BEFORE UPDATE OR DELETE
  ON online_tournament_private.start_attempts_v1 FOR EACH ROW
  EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE OR REPLACE FUNCTION public.op_tournament_prepare_tick_v1(p_authority jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;tour uuid;
  rd online_tournament_private.rounds_v1%ROWTYPE;prior online_tournament_private.start_requests_v1%ROWTYPE;
  attempt online_tournament_private.start_attempts_v1%ROWTYPE;
  member online_tournament_private.round_tables_v1%ROWTYPE;
  bound boolean;phase text;context jsonb;opened jsonb;clock jsonb;
BEGIN
  IF p_request_id IS NULL OR jsonb_typeof(p_authority)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>6
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch'])THEN
    RAISE EXCEPTION 'tournament_edge_authority_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;le:=(p_authority->>'leaseEpoch')::bigint;
  IF tab IS NULL OR actor IS NULL OR session IS NULL OR re IS NULL OR te IS NULL OR le IS NULL OR least(re,te,le)<1 THEN
    RAISE EXCEPTION 'tournament_edge_authority_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT b.tournament_id,r.phase INTO tour,phase FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-start:'||actor::text||':'||p_request_id::text,0));
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT * INTO prior FROM online_tournament_private.start_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload->>'tableId'IS DISTINCT FROM tab::text OR prior.payload->>'runtimeEpoch'IS DISTINCT FROM re::text
      OR prior.payload->>'tableEpoch'IS DISTINCT FROM te::text THEN
      RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('status','replayed','receipt',prior.receipt||jsonb_build_object('replayed',true));
  END IF;
  SELECT * INTO attempt FROM online_tournament_private.start_attempts_v1 WHERE actor_id=actor AND request_id=p_request_id;
  bound:=FOUND;
  IF bound THEN
    IF attempt.online_table_id IS DISTINCT FROM tab OR attempt.tournament_id IS DISTINCT FROM tour
      OR attempt.runtime_epoch IS DISTINCT FROM re OR attempt.table_epoch IS DISTINCT FROM te THEN
      RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    SELECT * INTO member FROM online_tournament_private.round_tables_v1
      WHERE tournament_id=tour AND round_no=attempt.round_no AND online_table_id=tab FOR UPDATE;
    IF NOT FOUND OR member.table_epoch IS DISTINCT FROM te
      OR member.expected_hand_no IS DISTINCT FROM attempt.expected_hand_no
      OR md5(member.starting_seats::text)IS DISTINCT FROM attempt.starting_seats_digest THEN
      RAISE EXCEPTION 'tournament_start_attempt_member_drift' USING ERRCODE='PT409';END IF;
    IF member.hand_id IS NOT NULL THEN
      PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
      RETURN jsonb_build_object('status','replayed','receipt',jsonb_build_object(
        'status','already_started','handId',member.hand_id,'handNo',member.expected_hand_no::text,
        'roundNo',member.round_no::text,'replayed',true));
    END IF;
  END IF;
  clock:=online_tournament_private.clock_context_v1(tour);
  IF phase<>'running'OR clock->>'status'IS DISTINCT FROM 'running'THEN
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('status','waiting','reason','clock_not_running');END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1((SELECT club_id FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour));
  SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=tour ORDER BY round_no DESC LIMIT 1;
  IF bound AND(rd.round_no IS DISTINCT FROM attempt.round_no OR rd.state IS DISTINCT FROM 'open')THEN
    RAISE EXCEPTION 'tournament_start_attempt_round_stale' USING ERRCODE='PT409';END IF;
  IF NOT bound AND(rd.round_no IS NULL OR rd.state='complete')THEN
    opened:=online_tournament_private.open_round_v1(actor,tour,re,coalesce(rd.round_no,0),p_request_id);
    IF opened->>'status'IS DISTINCT FROM 'round_opened'THEN
      PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
      RETURN jsonb_build_object('status','waiting','reason',opened->>'status');END IF;
    SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=tour ORDER BY round_no DESC LIMIT 1;
  END IF;
  -- Serialize with start/settlement before choosing the proof to bind.
  SELECT * INTO member FROM online_tournament_private.round_tables_v1
    WHERE tournament_id=tour AND round_no=rd.round_no AND online_table_id=tab FOR UPDATE;
  context:=public.op_tournament_start_context_v1(tab,actor,session,re,te,le);
  IF context->>'status'IN('ready','already_started')THEN
    IF member.online_table_id IS NULL OR member.table_epoch IS DISTINCT FROM te
      OR(context->'authority'->>'roundNo')::bigint IS DISTINCT FROM member.round_no THEN
      RAISE EXCEPTION 'tournament_start_attempt_round_stale' USING ERRCODE='PT409';END IF;
    IF NOT bound THEN
      INSERT INTO online_tournament_private.start_attempts_v1(actor_id,request_id,tournament_id,online_table_id,
        round_no,runtime_epoch,table_epoch,expected_hand_no,starting_seats_digest)
        VALUES(actor,p_request_id,tour,tab,member.round_no,re,te,member.expected_hand_no,md5(member.starting_seats::text));
    END IF;
    IF context->>'status'='already_started'THEN
      context:=jsonb_build_object('status','already_started','handId',member.hand_id,
        'handNo',member.expected_hand_no::text,'roundNo',member.round_no::text);
    END IF;
  END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  RETURN context;
END $$;

-- Preserve the controlled start body, adding only bound-intent checks and aliases.
DO $start_binding$
DECLARE definition text;anchor text;replacement text;
BEGIN
  definition:=pg_get_functiondef('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  anchor:='  prior online_tournament_private.start_requests_v1%ROWTYPE;';
  replacement:=anchor||E'\n  attempt online_tournament_private.start_attempts_v1%ROWTYPE;';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'tournament_start_attempt_declaration_drift';END IF;
  definition:=replace(definition,anchor,replacement);
  anchor:='  IF member.hand_id IS NOT NULL THEN';
  replacement:=$body$  SELECT * INTO attempt FROM online_tournament_private.start_attempts_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF attempt.online_table_id IS DISTINCT FROM tab OR attempt.tournament_id IS DISTINCT FROM rt.tournament_id
      OR attempt.runtime_epoch IS DISTINCT FROM re OR attempt.table_epoch IS DISTINCT FROM te
      OR attempt.round_no IS DISTINCT FROM rn OR attempt.expected_hand_no IS DISTINCT FROM member.expected_hand_no
      OR attempt.starting_seats_digest IS DISTINCT FROM md5(member.starting_seats::text)THEN
      RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  ELSE
    INSERT INTO online_tournament_private.start_attempts_v1(actor_id,request_id,tournament_id,online_table_id,
      round_no,runtime_epoch,table_epoch,expected_hand_no,starting_seats_digest)
      VALUES(actor,p_request_id,rt.tournament_id,tab,rn,re,te,member.expected_hand_no,md5(member.starting_seats::text));
  END IF;
  IF member.hand_id IS NOT NULL THEN$body$;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'tournament_start_attempt_member_anchor_drift';END IF;
  definition:=replace(definition,anchor,replacement);
  anchor:='''handId'',member.hand_id,''roundNo'',rn::text,''replayed'',false';
  replacement:='''handId'',member.hand_id,''handNo'',member.expected_hand_no::text,''roundNo'',rn::text,''replayed'',false';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'tournament_start_attempt_receipt_anchor_drift';END IF;
  definition:=replace(definition,anchor,replacement);
  EXECUTE definition;
END $start_binding$;

DO $jobs$
DECLARE definition text;anchor text;
BEGIN
  definition:=pg_get_functiondef('public.op_tournament_runner_jobs_v1(integer)'::regprocedure);
  anchor:='    ORDER BY tb.online_table_id LIMIT p_limit';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'tournament_start_attempt_jobs_anchor_drift';END IF;
  definition:=replace(definition,anchor,$body$      AND NOT EXISTS(SELECT 1 FROM public.online_poker_hands h
        WHERE h.table_id=tb.online_table_id AND h.status IN('dealing','betting'))
    ORDER BY tb.online_table_id LIMIT p_limit$body$);
  EXECUTE definition;
END $jobs$;
COMMIT;
