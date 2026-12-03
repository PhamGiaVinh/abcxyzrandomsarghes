-- CRITICAL rollback only after controlled manual Start UI and automatic runner are disabled.
-- Requires owner approval for the exact target. Retain immutable admissions, attempts, hands and receipts.
-- Preferred operational rollback: disable new controls and retain the qualified404 database.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_tournament_prepare_tick_v1(jsonb,uuid)','0a80b30ddd60e8858b502f72d3afc0a2'),
('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)','9f16d5adfd2f065dac36f4bd3b21e09e'),
('public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid)','c7d9a44cbfdb31fc1c44ff5de0ddc5e9'),
('public.op_tournament_prepare_tick_v2(jsonb,uuid,bigint)','860b5da7f42a0ff399169196f3048a12'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament404_rollback_source_drift';END IF;END LOOP;END $pins$;
CREATE OR REPLACE FUNCTION public.op_tournament_prepare_tick_v1(p_authority jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END $function$;
CREATE OR REPLACE FUNCTION public.op_tournament_start_hand_v1(p_authority jsonb, p_request_id uuid, p_state jsonb, p_deck jsonb, p_board_future jsonb, p_holes jsonb, p_events jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;rn bigint;
  rt online_tournament_private.runtimes_v1%ROWTYPE;
  member online_tournament_private.round_tables_v1%ROWTYPE;
  prior online_tournament_private.start_requests_v1%ROWTYPE;
  attempt online_tournament_private.start_attempts_v1%ROWTYPE;
  ctx jsonb;intent jsonb;result jsonb;receipt jsonb;deadline timestamptz;
BEGIN
  IF p_request_id IS NULL OR jsonb_typeof(p_authority)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>7
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch','roundNo'])THEN
    RAISE EXCEPTION 'tournament_start_authority_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;
  le:=(p_authority->>'leaseEpoch')::bigint;rn:=(p_authority->>'roundNo')::bigint;
  IF tab IS NULL OR actor IS NULL OR session IS NULL OR re IS NULL OR te IS NULL OR le IS NULL OR rn IS NULL
    OR least(re,te,le,rn)<1 THEN RAISE EXCEPTION 'tournament_start_authority_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT r.* INTO rt FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  intent:=jsonb_build_object('tableId',tab,'runtimeEpoch',re::text,'tableEpoch',te::text,'roundNo',rn::text);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-start:'||actor::text||':'||p_request_id::text,0));
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT * INTO prior FROM online_tournament_private.start_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  SELECT * INTO member FROM online_tournament_private.round_tables_v1
    WHERE tournament_id=rt.tournament_id AND round_no=rn AND online_table_id=tab FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_start_round_stale' USING ERRCODE='PT409';END IF;
  SELECT * INTO attempt FROM online_tournament_private.start_attempts_v1 WHERE actor_id=actor AND request_id=p_request_id;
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
  IF member.hand_id IS NOT NULL THEN
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('version',1,'status','already_started','handId',member.hand_id,'handNo',member.expected_hand_no::text,'roundNo',rn::text,'replayed',false);
  END IF;
  ctx:=public.op_tournament_start_context_v1(tab,actor,session,re,te,le);
  IF ctx->>'status'IS DISTINCT FROM 'ready'OR(ctx->'authority'->>'roundNo')::bigint IS DISTINCT FROM rn THEN
    RAISE EXCEPTION 'tournament_start_not_ready: %',ctx->>'reason' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
  PERFORM 1 FROM public.online_poker_seats WHERE table_id=tab ORDER BY seat_no FOR UPDATE;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(member.starting_seats)s
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=(s->>'entryId')::uuid
    LEFT JOIN public.online_poker_seats ps ON ps.table_id=tab AND ps.seat_no=(s->>'seat')::int
    LEFT JOIN public.tournament_entries e ON e.id=b.entry_id
    LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    WHERE b.online_table_id IS DISTINCT FROM tab OR b.seat_no IS DISTINCT FROM(s->>'seat')::int
      OR b.entry_epoch IS DISTINCT FROM(s->>'entryEpoch')::bigint
      OR ps.user_id IS DISTINCT FROM(s->>'playerId')::uuid OR ps.stack IS DISTINCT FROM(s->>'stack')::bigint
      OR ps.status IS DISTINCT FROM 'sitting'OR e.player_id IS DISTINCT FROM ps.user_id
      OR e.status IS DISTINCT FROM 'seated'OR reg.status IS DISTINCT FROM 'confirmed')THEN
    RAISE EXCEPTION 'tournament_start_entry_stale' USING ERRCODE='PT409';END IF;
  IF jsonb_typeof(p_state)IS DISTINCT FROM 'object'OR jsonb_typeof(p_state->'seats')IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_state->'seats')<>jsonb_array_length(member.starting_seats)
    OR(p_state->'config'->>'tableId')::uuid IS DISTINCT FROM tab
    OR(p_state->'config'->>'handNo')::bigint IS DISTINCT FROM member.expected_hand_no
    OR p_state->'config'->>'sb'IS DISTINCT FROM ctx->'level'->>'smallBlind'
    OR p_state->'config'->>'bb'IS DISTINCT FROM ctx->'level'->>'bigBlind'
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(member.starting_seats)s WHERE NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(p_state->'seats')ps WHERE ps->>'seat'=s->>'seat'
        AND ps->>'playerId'=s->>'playerId'AND ps->>'startingStack'=s->>'stack'))THEN
    RAISE EXCEPTION 'tournament_start_frozen_state_mismatch' USING ERRCODE='22023';END IF;
  IF(ctx->'level'->>'ante')::bigint>0 THEN
    IF(p_state->'config'->>'schemaVersion')::int IS DISTINCT FROM 2
      OR p_state->'config'->'bigBlindAnte'->>'amount'IS DISTINCT FROM ctx->'level'->>'ante'
      OR p_state->'config'->'bigBlindAnte'->>'priority'IS DISTINCT FROM rt.rules->>'shortStackPriority'THEN
      RAISE EXCEPTION 'tournament_start_ante_mismatch' USING ERRCODE='22023';END IF;
  ELSIF p_state->'config'?'bigBlindAnte'OR(p_state->'config'->>'schemaVersion')::int IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'tournament_start_ante_mismatch' USING ERRCODE='22023';END IF;
  IF p_state->>'status'NOT IN('dealing','betting','complete')THEN
    RAISE EXCEPTION 'tournament_start_state_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  IF online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'IS DISTINCT FROM 'running'THEN
    RAISE EXCEPTION 'tournament_start_clock_not_running' USING ERRCODE='55000';END IF;
  PERFORM online_tournament_private.assert_start_lineage_v2(ctx,p_events,p_state);
  SELECT CASE WHEN p_state->>'toAct'IS NOT NULL THEN clock_timestamp()+make_interval(secs=>act_timeout_secs)END
    INTO deadline FROM public.online_poker_tables WHERE id=tab;
  INSERT INTO online_tournament_private.write_contexts_v1 VALUES(txid_current(),pg_backend_pid(),tab,'start',(p_state->'config'->>'handId')::uuid);
  result:=public.op_start_hand(p_state,p_deck,p_board_future,p_holes,p_events,rt.rules->>'engineVersion',deadline,actor);
  IF result->>'outcome'IS DISTINCT FROM 'ok'THEN RAISE EXCEPTION 'tournament_start_rejected: %',result USING ERRCODE='PT409';END IF;
  UPDATE online_tournament_private.round_tables_v1 SET hand_id=(result->>'hand_id')::uuid,state='running'
    WHERE tournament_id=rt.tournament_id AND round_no=rn AND online_table_id=tab;
  IF p_state->>'status'='complete'THEN PERFORM online_tournament_private.settle_hand_v1((result->>'hand_id')::uuid);END IF;
  DELETE FROM online_tournament_private.write_contexts_v1 WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND online_table_id=tab;
  receipt:=jsonb_build_object('version',1,'status','started','tableId',tab,'tournamentId',rt.tournament_id,
    'roundNo',rn::text,'handId',result->>'hand_id','handNo',member.expected_hand_no::text,
    'requestId',p_request_id,'actorId',actor,'replayed',false);
  INSERT INTO online_tournament_private.start_requests_v1(actor_id,request_id,online_table_id,round_no,hand_id,payload,receipt)
    VALUES(actor,p_request_id,tab,rn,(result->>'hand_id')::uuid,intent,receipt);
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  IF online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'IS DISTINCT FROM 'running'
    AND NOT(p_state->>'status'='complete'AND EXISTS(SELECT 1 FROM online_tournament_private.result_cases_v1 c
      WHERE c.tournament_id=rt.tournament_id AND c.round_no=rn AND c.runtime_epoch=re))THEN
    RAISE EXCEPTION 'tournament_start_clock_not_running' USING ERRCODE='55000';END IF;
  RETURN receipt;
END $function$;
CREATE OR REPLACE FUNCTION public.op_tournament_get_start_receipt_v1(p_table_id uuid, p_runtime_epoch bigint, p_table_epoch bigint, p_request_id uuid, p_expected_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();tour uuid;club uuid;phase text;result jsonb;proof jsonb;
 prior online_tournament_private.start_requests_v1%ROWTYPE;
 attempt online_tournament_private.start_attempts_v1%ROWTYPE;
 member online_tournament_private.round_tables_v1%ROWTYPE;
 hand public.online_poker_hands%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_start_receipt_actor_changed' USING ERRCODE='42501';END IF;
 IF p_table_id IS NULL OR p_request_id IS NULL OR p_runtime_epoch IS NULL OR p_runtime_epoch<1 OR p_table_epoch IS NULL OR p_table_epoch<1 THEN
  RAISE EXCEPTION 'tournament_start_receipt_intent_invalid' USING ERRCODE='22023';END IF;
 SELECT b.tournament_id,r.club_id INTO tour,club FROM online_tournament_private.table_bindings_v1 b
  JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
 PERFORM 1 FROM public.tournaments WHERE id=tour AND club_id=club FOR SHARE;
 SELECT r.phase INTO phase FROM online_tournament_private.runtimes_v1 r WHERE tournament_id=tour AND club_id=club FOR SHARE;
 PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id AND tournament_id=tour FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'tournament_start_receipt_scope_changed' USING ERRCODE='42501';END IF;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
 -- Same key as the immutable Start writer. Missing is never permission to clear.
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('tournament-start:'||actor::text||':'||p_request_id::text,0));
 result:=jsonb_build_object('version',1,'actorId',actor,'tableId',p_table_id,'requestId',p_request_id,
  'runtimeEpoch',p_runtime_epoch::text,'tableEpoch',p_table_epoch::text,'status','missing');
 SELECT * INTO prior FROM online_tournament_private.start_requests_v1 WHERE actor_id=actor AND request_id=p_request_id FOR SHARE;
 IF FOUND THEN
  IF prior.online_table_id IS DISTINCT FROM p_table_id OR prior.payload->>'tableId' IS DISTINCT FROM p_table_id::text
   OR prior.payload->>'runtimeEpoch' IS DISTINCT FROM p_runtime_epoch::text OR prior.payload->>'tableEpoch' IS DISTINCT FROM p_table_epoch::text THEN
   RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  SELECT * INTO hand FROM public.online_poker_hands WHERE id=prior.hand_id FOR SHARE;
  IF NOT FOUND OR hand.table_id IS DISTINCT FROM p_table_id OR prior.receipt->>'status' IS DISTINCT FROM 'started'
   OR prior.receipt->>'handId' IS DISTINCT FROM hand.id::text OR prior.receipt->>'handNo' IS DISTINCT FROM hand.hand_no::text
   OR prior.receipt->>'roundNo' IS DISTINCT FROM prior.round_no::text OR prior.receipt->>'tournamentId' IS DISTINCT FROM tour::text
   OR prior.receipt->>'actorId' IS DISTINCT FROM actor::text OR prior.receipt->>'requestId' IS DISTINCT FROM p_request_id::text THEN
   RAISE EXCEPTION 'tournament_start_receipt_proof_drift' USING ERRCODE='23514';END IF;
  proof:=jsonb_build_object('status','started','handId',hand.id,'handNo',hand.hand_no::text,'roundNo',prior.round_no::text);
 ELSE
  SELECT * INTO attempt FROM online_tournament_private.start_attempts_v1 WHERE actor_id=actor AND request_id=p_request_id FOR SHARE;
  IF FOUND THEN
   IF attempt.online_table_id IS DISTINCT FROM p_table_id OR attempt.tournament_id IS DISTINCT FROM tour
    OR attempt.runtime_epoch IS DISTINCT FROM p_runtime_epoch OR attempt.table_epoch IS DISTINCT FROM p_table_epoch THEN
    RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
   SELECT * INTO member FROM online_tournament_private.round_tables_v1
    WHERE tournament_id=tour AND online_table_id=p_table_id AND round_no=attempt.round_no FOR SHARE;
   IF NOT FOUND OR member.table_epoch IS DISTINCT FROM attempt.table_epoch OR member.expected_hand_no IS DISTINCT FROM attempt.expected_hand_no
    OR md5(member.starting_seats::text) IS DISTINCT FROM attempt.starting_seats_digest THEN
    RAISE EXCEPTION 'tournament_start_receipt_member_drift' USING ERRCODE='23514';END IF;
   result:=result||jsonb_build_object('status','pending');
   IF member.hand_id IS NOT NULL THEN
    SELECT * INTO hand FROM public.online_poker_hands WHERE id=member.hand_id FOR SHARE;
    IF NOT FOUND OR hand.table_id IS DISTINCT FROM p_table_id OR hand.hand_no IS DISTINCT FROM member.expected_hand_no THEN
     RAISE EXCEPTION 'tournament_start_receipt_proof_drift' USING ERRCODE='23514';END IF;
    proof:=jsonb_build_object('status','already_started','handId',hand.id,'handNo',hand.hand_no::text,'roundNo',member.round_no::text);
   END IF;
  END IF;
 END IF;
 IF proof IS NOT NULL THEN result:=result||jsonb_build_object('status','found','receipt',proof);END IF;
 -- A completed runtime cannot accept a later Start commit. Under these locks,
 -- an absent original proof is terminal; missing during active play never is.
 IF proof IS NULL AND phase='complete' THEN result:=result||jsonb_build_object('status','not_applied','reason','runtime_complete');END IF;
 PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
 RETURN result;
END $function$;
DROP FUNCTION public.op_tournament_prepare_tick_v2(jsonb,uuid,bigint);
COMMIT;
