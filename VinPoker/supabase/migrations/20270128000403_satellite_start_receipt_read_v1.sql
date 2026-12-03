-- Read an original Start proof without claiming, renewing or starting anything.
-- CRITICAL: isolated TEST qualification and scoped production approval required.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
 FOR target IN SELECT * FROM (VALUES
  ('online_tournament_private.assert_scope_v1(uuid,uuid,uuid)','7c5352adb6d2b6e513895153b0d8bf54'),
  ('online_tournament_private.assert_actor_v1(uuid,uuid)','8f8e0b727a209ba0aee5d039eb1a1a31'),
  ('online_tournament_private.freeze_v1()','46fdba7a80785fc1ade6d7f4b02497a0'),
  ('public.op_tournament_prepare_tick_v1(jsonb,uuid)','943244e062e665a3d5876ce1f79639e1')
 )p(signature,digest) LOOP
  IF to_regprocedure(target.signature) IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature))) IS DISTINCT FROM target.digest THEN
   RAISE EXCEPTION 'tournament_start_receipt_parent_drift: %',target.signature;
  END IF;
 END LOOP;
END $parents$;

CREATE FUNCTION public.op_tournament_get_start_receipt_v1(p_table_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_request_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_start_receipt_v1(uuid,bigint,bigint,uuid,uuid) TO authenticated;
COMMIT;
