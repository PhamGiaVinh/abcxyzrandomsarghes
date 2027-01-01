-- WIP: preparation and controlled table/runner setup. No playable lifecycle yet.
-- Not release-qualified: final catalog/replay guards, complete lifecycle,
-- actual HTTP/WS/UI and combined restore are still required.
BEGIN;

CREATE SCHEMA online_tournament_private;
REVOKE ALL ON SCHEMA online_tournament_private FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE online_tournament_private.runtimes_v1 (
  tournament_id uuid PRIMARY KEY REFERENCES public.tournaments(id),
  club_id uuid NOT NULL REFERENCES public.clubs(id),
  phase text NOT NULL DEFAULT 'prepared' CHECK(phase IN('prepared','running','paused','awaiting_td','complete')),
  runtime_epoch bigint NOT NULL DEFAULT 1 CHECK(runtime_epoch>0),
  rules jsonb NOT NULL,
  starting_stack bigint NOT NULL CHECK(starting_stack>0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE online_tournament_private.entries_v1 (
  entry_id uuid PRIMARY KEY REFERENCES public.tournament_entries(id),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  registration_id uuid NOT NULL REFERENCES public.tournament_registrations(id),
  player_id uuid NOT NULL REFERENCES auth.users(id),
  initial_stack bigint NOT NULL CHECK(initial_stack>0),
  source_table_id uuid,
  source_seat_id uuid,
  source_seat_number integer,
  UNIQUE(tournament_id,player_id),
  UNIQUE(registration_id)
);
CREATE TABLE online_tournament_private.prepare_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL UNIQUE REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  payload jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.runtimes_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.entries_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.prepare_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA online_tournament_private FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION online_tournament_private.valid_rules_v1(p_rules jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE v_level jsonb; v_index integer:=0; v_sb bigint; v_bb bigint; v_ante bigint;
BEGIN
  IF p_rules IS NULL OR jsonb_typeof(p_rules)<>'object' OR pg_column_size(p_rules)>1048576 THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_rules))<>7
    OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_rules)k WHERE k NOT IN('version','engineVersion','buttonPolicy','anteMode','shortStackPriority','maxSeats','levels'))
    OR p_rules->>'version' IS DISTINCT FROM 'online-tournament-rules-v1'
    OR p_rules->>'engineVersion' IS DISTINCT FROM 'ge-1.7'
    OR p_rules->>'buttonPolicy' IS DISTINCT FROM 'dead-button-v1'
    OR coalesce(p_rules->>'anteMode','') NOT IN('none','big-blind')
    OR coalesce(p_rules->>'shortStackPriority','') NOT IN('blinds_first','ante_first')
    OR jsonb_typeof(p_rules->'maxSeats') IS DISTINCT FROM 'number'
    OR (p_rules->>'maxSeats') !~ '^[0-9]+$'
    OR (p_rules->>'maxSeats')::numeric NOT BETWEEN 2 AND 10
    OR jsonb_typeof(p_rules->'levels') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_rules->'levels') NOT BETWEEN 1 AND 128 THEN RETURN false; END IF;
  FOR v_level IN SELECT value FROM jsonb_array_elements(p_rules->'levels') LOOP
    v_index:=v_index+1;
    IF jsonb_typeof(v_level) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    IF (SELECT count(*)FROM jsonb_object_keys(v_level))<>6
      OR EXISTS(SELECT 1 FROM jsonb_object_keys(v_level)k WHERE k NOT IN('level','smallBlind','bigBlind','ante','durationSeconds','isBreak'))
      OR jsonb_typeof(v_level->'level') IS DISTINCT FROM 'number'
      OR (v_level->>'level') IS DISTINCT FROM v_index::text
      OR jsonb_typeof(v_level->'durationSeconds') IS DISTINCT FROM 'number'
      OR (v_level->>'durationSeconds') !~ '^[0-9]+$'
      OR (v_level->>'durationSeconds')::numeric NOT BETWEEN 1 AND 86400
      OR jsonb_typeof(v_level->'isBreak') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(v_level->'smallBlind') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_level->'bigBlind') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_level->'ante') IS DISTINCT FROM 'string'
      OR coalesce(v_level->>'smallBlind','') !~ '^(0|[1-9][0-9]{0,15})$'
      OR coalesce(v_level->>'bigBlind','') !~ '^(0|[1-9][0-9]{0,15})$'
      OR coalesce(v_level->>'ante','') !~ '^(0|[1-9][0-9]{0,15})$' THEN RETURN false; END IF;
    v_sb:=(v_level->>'smallBlind')::bigint;v_bb:=(v_level->>'bigBlind')::bigint;v_ante:=(v_level->>'ante')::bigint;
    IF greatest(v_sb,v_bb,v_ante)>9007199254740991 THEN RETURN false; END IF;
    IF (v_level->>'isBreak')::boolean THEN
      IF v_sb<>0 OR v_bb<>0 OR v_ante<>0 THEN RETURN false; END IF;
    ELSIF v_sb<=0 OR v_bb<v_sb OR (p_rules->>'anteMode'='none'AND v_ante<>0) THEN RETURN false;
    END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN data_exception THEN RETURN false;
END $$;

CREATE FUNCTION online_tournament_private.assert_actor_v1(p_actor uuid,p_club uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
  IF p_actor IS NULL OR NOT(
    EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club AND c.owner_id=p_actor)
    OR public.is_club_floor(p_actor,p_club)
  ) THEN RAISE EXCEPTION 'tournament_runtime_actor_not_allowed' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION online_tournament_private.assert_scope_v1(p_actor uuid,p_tournament_id uuid,p_club_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
  IF p_club_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=p_tournament_id AND t.club_id=p_club_id)
    OR EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 r WHERE r.tournament_id=p_tournament_id AND r.club_id IS DISTINCT FROM p_club_id) THEN
    RAISE EXCEPTION 'tournament_runtime_source_scope_changed' USING ERRCODE='42501';
  END IF;
  PERFORM online_tournament_private.assert_actor_v1(p_actor,p_club_id);
END $$;

CREATE FUNCTION online_tournament_private.freeze_v1()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'tournament_runtime_frozen_fields_immutable' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME<>'runtimes_v1' THEN
    RAISE EXCEPTION 'tournament_runtime_frozen_fields_immutable' USING ERRCODE='23514';
  END IF;
  IF ROW(NEW.tournament_id,NEW.club_id,NEW.rules,NEW.starting_stack,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.tournament_id,OLD.club_id,OLD.rules,OLD.starting_stack,OLD.created_by,OLD.created_at) THEN
    RAISE EXCEPTION 'tournament_runtime_frozen_fields_immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER runtime_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.runtimes_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER entry_snapshot_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.entries_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER prepare_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.prepare_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.prepare_v1(p_tournament_id uuid,p_rules jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_tour public.tournaments%ROWTYPE;
  v_prior online_tournament_private.prepare_requests_v1%ROWTYPE;
  v_payload jsonb;v_entries jsonb;v_entry record;v_proof jsonb;
BEGIN
  IF v_actor IS NULL OR p_tournament_id IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'tournament_runtime_actor_not_allowed' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_tour.club_id);
  SELECT * INTO v_tour FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_tour.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_prepare:'||v_actor::text||':'||p_request_id::text,0));
  v_payload:=jsonb_build_object('tournamentId',p_tournament_id,'rules',p_rules);
  SELECT * INTO v_prior FROM online_tournament_private.prepare_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023'; END IF;
    PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_tour.club_id);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF NOT online_tournament_private.valid_rules_v1(p_rules) THEN RAISE EXCEPTION 'tournament_runtime_rules_invalid' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id) THEN
    RAISE EXCEPTION 'tournament_runtime_already_prepared' USING ERRCODE='23505'; END IF;
  IF v_tour.live_status IS DISTINCT FROM 'registering' OR v_tour.starting_stack IS NULL OR v_tour.starting_stack<=0
    OR EXISTS(SELECT 1 FROM public.tournament_hands h WHERE h.tournament_id=p_tournament_id) THEN
    RAISE EXCEPTION 'tournament_runtime_source_not_pristine' USING ERRCODE='23514'; END IF;
  INSERT INTO online_tournament_private.runtimes_v1(tournament_id,club_id,rules,starting_stack,created_by)
    VALUES(p_tournament_id,v_tour.club_id,p_rules,v_tour.starting_stack,v_actor);
  FOR v_entry IN
    SELECT e.* FROM public.tournament_entries e JOIN public.tournament_registrations r ON r.id=e.registration_id
    WHERE e.tournament_id=p_tournament_id AND r.tournament_id=e.tournament_id AND r.club_id=v_tour.club_id
      AND r.player_id=e.player_id AND r.status='confirmed'AND(r.total_pay=0 OR r.cashier_paid_at IS NOT NULL)
      AND e.status IN('registered','seated')
    ORDER BY e.id FOR SHARE OF e,r
  LOOP
    IF v_entry.current_stack IS DISTINCT FROM v_tour.starting_stack THEN
      RAISE EXCEPTION 'tournament_runtime_source_not_pristine' USING ERRCODE='23514'; END IF;
    INSERT INTO online_tournament_private.entries_v1(entry_id,tournament_id,registration_id,player_id,initial_stack,source_table_id,source_seat_id,source_seat_number)
      VALUES(v_entry.id,p_tournament_id,v_entry.registration_id,v_entry.player_id,v_tour.starting_stack,v_entry.table_id,v_entry.seat_id,v_entry.seat_number);
  END LOOP;
  SELECT jsonb_agg(jsonb_build_object('entryId',e.entry_id,'registrationId',e.registration_id,'playerId',e.player_id,'initialStack',e.initial_stack::text)ORDER BY e.entry_id)
    INTO v_entries FROM online_tournament_private.entries_v1 e WHERE e.tournament_id=p_tournament_id;
  IF v_entries IS NULL OR jsonb_array_length(v_entries)<2 THEN RAISE EXCEPTION 'tournament_runtime_not_enough_entries' USING ERRCODE='23514'; END IF;
  v_proof:=jsonb_build_object('version',1,'status','prepared','runtimeEpoch',1,'tournamentId',p_tournament_id,'clubId',v_tour.club_id,
    'actorId',v_actor,'requestId',p_request_id,'replayed',false,'rules',p_rules,'startingStack',v_tour.starting_stack::text,'entries',v_entries);
  INSERT INTO online_tournament_private.prepare_requests_v1(actor_id,request_id,tournament_id,payload,receipt)VALUES(v_actor,p_request_id,p_tournament_id,v_payload,v_proof);
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_tour.club_id);
  RETURN v_proof;
END $$;

CREATE FUNCTION public.op_tournament_prepare_v1(p_tournament_id uuid,p_rules jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
  SELECT online_tournament_private.prepare_v1(p_tournament_id,p_rules,p_request_id)
$$;
CREATE FUNCTION public.op_get_tournament_runtime_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_club uuid;v_proof jsonb;
BEGIN
  SELECT club_id INTO v_club FROM public.tournaments WHERE id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
  SELECT r.receipt INTO v_proof FROM online_tournament_private.prepare_requests_v1 r WHERE r.tournament_id=p_tournament_id FOR SHARE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
  IF v_proof IS NULL THEN RETURN jsonb_build_object('version',1,'status','not_prepared','tournamentId',p_tournament_id); END IF;
  RETURN v_proof||jsonb_build_object('replayed',true);
END $$;
-- Closed-tournament visibility. This does not activate seats or an engine path.
CREATE TABLE online_tournament_private.table_bindings_v1 (
  online_table_id uuid PRIMARY KEY REFERENCES public.online_poker_tables(id),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  table_epoch bigint NOT NULL DEFAULT 1 CHECK(table_epoch>0)
);
CREATE TABLE online_tournament_private.viewers_v1 (
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  viewer_id uuid NOT NULL REFERENCES auth.users(id),
  allowed boolean NOT NULL,
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tournament_id,viewer_id)
);
CREATE TABLE online_tournament_private.viewer_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  viewer_id uuid NOT NULL REFERENCES auth.users(id),
  payload jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.table_bindings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.viewers_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.viewer_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA online_tournament_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER viewer_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.viewer_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.can_read_table_v1(p_table_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_tour uuid;v_club uuid;
BEGIN
  SELECT b.tournament_id INTO v_tour FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id=p_table_id;
  IF NOT FOUND THEN RETURN true; END IF;
  IF v_actor IS NULL THEN RETURN false; END IF;
  SELECT r.club_id INTO v_club FROM online_tournament_private.runtimes_v1 r
    JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
    JOIN public.online_poker_tables ot ON ot.id=p_table_id AND ot.club_id=r.club_id
    WHERE r.tournament_id=v_tour;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=v_club AND c.owner_id=v_actor)
    OR public.is_club_floor(v_actor,v_club)
    OR EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 p
      JOIN public.tournament_entries e ON e.id=p.entry_id AND e.tournament_id=p.tournament_id AND e.player_id=p.player_id
      JOIN public.tournament_registrations reg ON reg.id=p.registration_id AND reg.player_id=p.player_id AND reg.tournament_id=p.tournament_id AND reg.club_id=v_club
      WHERE p.tournament_id=v_tour AND p.player_id=v_actor AND e.status<>'cancelled'AND reg.status='confirmed')
    OR EXISTS(SELECT 1 FROM online_tournament_private.viewers_v1 v WHERE v.tournament_id=v_tour AND v.viewer_id=v_actor AND v.allowed);
END $$;
CREATE FUNCTION online_tournament_private.can_read_hand_v1(p_hand_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT coalesce((SELECT online_tournament_private.can_read_table_v1(h.table_id)FROM public.online_poker_hands h WHERE h.id=p_hand_id),false)
$$;

CREATE FUNCTION public.op_tournament_set_viewer_v1(p_tournament_id uuid,p_viewer_id uuid,p_allowed boolean,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_club uuid;v_payload jsonb;v_receipt jsonb;v_current boolean;
  v_prior online_tournament_private.viewer_requests_v1%ROWTYPE;
BEGIN
  SELECT r.club_id INTO v_club FROM online_tournament_private.runtimes_v1 r
    JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id WHERE r.tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
  IF p_viewer_id IS NULL OR p_allowed IS NULL OR p_request_id IS NULL OR v_club IS NULL THEN
    RAISE EXCEPTION 'tournament_runtime_viewer_request_invalid' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_viewer:'||v_actor::text||':'||p_request_id::text,0));
  v_payload:=jsonb_build_object('tournamentId',p_tournament_id,'viewerId',p_viewer_id,'allowed',p_allowed);
  SELECT * INTO v_prior FROM online_tournament_private.viewer_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023'; END IF;
    SELECT v.allowed INTO v_current FROM online_tournament_private.viewers_v1 v WHERE v.tournament_id=p_tournament_id AND v.viewer_id=p_viewer_id;
    PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true,'currentAllowed',coalesce(v_current,false));
  END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_viewer_id)THEN RAISE EXCEPTION 'tournament_runtime_viewer_request_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO online_tournament_private.viewers_v1(tournament_id,viewer_id,allowed,updated_by)
    VALUES(p_tournament_id,p_viewer_id,p_allowed,v_actor)
    ON CONFLICT(tournament_id,viewer_id)DO UPDATE SET allowed=excluded.allowed,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  v_receipt:=jsonb_build_object('version',1,'status','viewer_updated','tournamentId',p_tournament_id,'viewerId',p_viewer_id,
    'actorId',v_actor,'requestId',p_request_id,'allowed',p_allowed,'replayed',false,'currentAllowed',p_allowed);
  INSERT INTO online_tournament_private.viewer_requests_v1(actor_id,request_id,tournament_id,viewer_id,payload,receipt)
    VALUES(v_actor,p_request_id,p_tournament_id,p_viewer_id,v_payload,v_receipt);
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_club);
  RETURN v_receipt;
END $$;

DO $$
DECLARE v_row record;
BEGIN
  FOR v_row IN SELECT * FROM (VALUES
    ('online_poker_tables','op_tables_select'),('online_poker_seats','op_seats_select'),
    ('online_poker_hands','op_hands_select'),('online_poker_hand_seats','op_hand_seats_select'),
    ('online_poker_hand_events','op_hand_events_select'),('online_poker_hand_snapshots','op_hand_snapshots_select')
  )v(table_name,policy_name)LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='public'AND p.tablename=v_row.table_name AND p.policyname=v_row.policy_name
      AND p.cmd='SELECT'AND p.roles=ARRAY['public']::name[] AND p.qual='true'AND p.with_check IS NULL)THEN
      RAISE EXCEPTION 'tournament_runtime_read_policy_catalog_drift: %',v_row.table_name;
    END IF;
  END LOOP;
END $$;
ALTER POLICY op_tables_select ON public.online_poker_tables USING(online_tournament_private.can_read_table_v1(id));
ALTER POLICY op_seats_select ON public.online_poker_seats USING(online_tournament_private.can_read_table_v1(table_id));
ALTER POLICY op_hands_select ON public.online_poker_hands USING(online_tournament_private.can_read_table_v1(table_id));
ALTER POLICY op_hand_seats_select ON public.online_poker_hand_seats USING(online_tournament_private.can_read_hand_v1(hand_id));
ALTER POLICY op_hand_events_select ON public.online_poker_hand_events USING(online_tournament_private.can_read_hand_v1(hand_id));
ALTER POLICY op_hand_snapshots_select ON public.online_poker_hand_snapshots USING(online_tournament_private.can_read_hand_v1(hand_id));
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_tables FOR SELECT TO service_role USING(true);
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_seats FOR SELECT TO service_role USING(true);
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_hands FOR SELECT TO service_role USING(true);
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_hand_seats FOR SELECT TO service_role USING(true);
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_hand_events FOR SELECT TO service_role USING(true);
CREATE POLICY op_tournament_service_read_v1 ON public.online_poker_hand_snapshots FOR SELECT TO service_role USING(true);

-- Refuse the bound-table legacy API before its old ledger-key replay shortcut.
DO $guard$ BEGIN
  IF md5(pg_get_functiondef('public.op_stand_up(uuid,text)'::regprocedure))<> 'e865806c5999570c94455bb28bcff931' THEN
    RAISE EXCEPTION 'tournament_runtime_stand_up_catalog_drift';
  END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.op_stand_up(p_table_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_seat    public.online_poker_seats%ROWTYPE;
  v_balance bigint;
  v_new_bal bigint;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('outcome', 'unauthenticated');
  END IF;
  IF NOT public.op_is_enabled() THEN
    RETURN jsonb_build_object('outcome', 'disabled');
  END IF;

  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id=p_table_id)THEN
    RAISE EXCEPTION 'tournament_runtime_requires_controlled_writer' USING ERRCODE='23514';
  END IF;

  IF EXISTS (SELECT 1 FROM public.online_poker_chip_ledger WHERE idempotency_key = p_idempotency_key) THEN
    RETURN jsonb_build_object('outcome', 'ok', 'idempotent', true);
  END IF;

  SELECT * INTO v_seat FROM public.online_poker_seats
  WHERE table_id = p_table_id AND user_id = v_uid AND status IN ('sitting', 'sitting_out')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_seated');
  END IF;

  -- Cannot stand up while DEALT INTO an active hand. GE-2J: include 'folded' (was
  -- ('active','allin') only) so a folded player can no longer leave mid-hand and cash out
  -- a STALE online_poker_seats.stack (= pre-hand buy-in). They wait until the hand
  -- completes — at which point the GE-2I writeback (20260907000000) has set seats.stack to
  -- the correct final amount — then stand up and cash out correctly. Sitting-out players
  -- (not dealt in) are unaffected: they have no hand_seats row in the active hand.
  IF EXISTS (
    SELECT 1 FROM public.online_poker_hands h
    JOIN public.online_poker_hand_seats hs ON hs.hand_id = h.id
    WHERE h.table_id = p_table_id AND h.status IN ('dealing', 'betting')
      AND hs.seat_no = v_seat.seat_no AND hs.status IN ('active', 'folded', 'allin')
  ) THEN
    RETURN jsonb_build_object('outcome', 'in_active_hand');
  END IF;

  -- Cash seat stack back to the wallet (play money).
  INSERT INTO public.online_poker_player_accounts (user_id, balance) VALUES (v_uid, 0)
  ON CONFLICT (user_id) DO NOTHING;
  SELECT balance INTO v_balance FROM public.online_poker_player_accounts
  WHERE user_id = v_uid FOR UPDATE;
  v_new_bal := v_balance + v_seat.stack;
  UPDATE public.online_poker_player_accounts SET balance = v_new_bal, updated_at = now()
  WHERE user_id = v_uid;
  IF v_seat.stack > 0 THEN
    INSERT INTO public.online_poker_chip_ledger (user_id, table_id, type, amount, balance_after, idempotency_key)
    VALUES (v_uid, p_table_id, 'cashout', v_seat.stack, v_new_bal, p_idempotency_key);
  END IF;

  UPDATE public.online_poker_seats
  SET user_id = NULL, stack = 0, status = 'empty'
  WHERE id = v_seat.id;

  RETURN jsonb_build_object('outcome', 'ok', 'cashed_out', v_seat.stack::text, 'wallet', v_new_bal::text);
END;
$function$;

-- Until the controlled tournament writer/lease path is implemented, legacy
-- table/seat/hand writes cannot operate on bound tables. A current participant's
-- own presence heartbeat remains a non-gameplay update.
CREATE FUNCTION online_tournament_private.guard_bound_write_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old_table uuid;v_new_table uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_old_table:=OLD.id;ELSE v_old_table:=OLD.table_id;END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_new_table:=NEW.id;ELSE v_new_table:=NEW.table_id;END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id IN(v_old_table,v_new_table))THEN
    IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='UPDATE' THEN
      IF (to_jsonb(NEW)-'last_seen_at')=(to_jsonb(OLD)-'last_seen_at')AND OLD.user_id=auth.uid()
        AND online_tournament_private.can_read_table_v1(OLD.table_id) THEN RETURN NEW;END IF;
    END IF;
    RAISE EXCEPTION 'tournament_runtime_requires_controlled_writer' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tournament_bound_table_write_v1 BEFORE UPDATE OR DELETE ON public.online_poker_tables FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_bound_write_v1();
CREATE TRIGGER tournament_bound_seat_write_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.online_poker_seats FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_bound_write_v1();
CREATE TRIGGER tournament_bound_hand_write_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.online_poker_hands FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_bound_write_v1();

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA online_tournament_private FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION online_tournament_private.can_read_table_v1(uuid),online_tournament_private.can_read_hand_v1(uuid) TO anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_set_viewer_v1(uuid,uuid,boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_set_viewer_v1(uuid,uuid,boolean,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.op_tournament_prepare_v1(uuid,jsonb,uuid),public.op_get_tournament_runtime_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_prepare_v1(uuid,jsonb,uuid),public.op_get_tournament_runtime_v1(uuid) TO authenticated;
-- Initial forced-payment completion must settle seats atomically.
DO $$ BEGIN IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.op_start_hand(jsonb,jsonb,jsonb,jsonb,jsonb,text,timestamp with time zone,uuid)'::regprocedure) IS DISTINCT FROM '10282a2bb252d87125652c048de5d502' THEN RAISE EXCEPTION 'online_start_source_drift'; END IF; END $$;
CREATE OR REPLACE FUNCTION public.op_start_hand(p_state jsonb, p_deck jsonb, p_board_future jsonb, p_holes jsonb, p_events jsonb, p_engine_version text, p_act_deadline timestamp with time zone, p_actor_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hand_id   uuid := (p_state->'config'->>'handId')::uuid;
  v_table_id  uuid := (p_state->'config'->>'tableId')::uuid;
  v_hand_no   bigint := (p_state->'config'->>'handNo')::bigint;
  v_button    int := (p_state->'config'->>'buttonSeat')::int;
  v_schema_v  int := (p_state->'config'->>'schemaVersion')::int;
BEGIN
  IF NOT public.op_is_enabled() THEN
    RETURN jsonb_build_object('outcome', 'disabled');
  END IF;

  -- Public state must never carry secret data.
  IF p_state ? 'deck'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_state->'seats') s WHERE s ? 'holeCards') THEN
    RETURN jsonb_build_object('outcome', 'rejected', 'detail', 'public state carries secret data');
  END IF;

  -- Serialize starts against seat cashout and prior-hand settlement. No hand row
  -- lock is taken after seat locks: action settlement already locks hand -> seats.
  PERFORM 1 FROM public.online_poker_seats
  WHERE table_id=v_table_id ORDER BY seat_no FOR UPDATE;

  -- One active hand per table (the partial unique index is the hard backstop).
  IF EXISTS (SELECT 1 FROM public.online_poker_hands
             WHERE table_id = v_table_id AND status IN ('dealing', 'betting')) THEN
    RETURN jsonb_build_object('outcome', 'already_active');
  END IF;

  -- Engine preparation may have raced a cashout, rebuy or completed hand.
  -- Refuse stale inputs before writing a hand, secrets, events or settled stacks.
  IF jsonb_array_length(p_state->'seats') < 2
    OR (SELECT count(DISTINCT s->>'seat') FROM jsonb_array_elements(p_state->'seats') s) <> jsonb_array_length(p_state->'seats')
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_state->'seats') s
      LEFT JOIN public.online_poker_seats ps ON ps.table_id=v_table_id AND ps.seat_no=(s->>'seat')::int
      WHERE ps.id IS NULL OR ps.user_id IS DISTINCT FROM (s->>'playerId')::uuid
        OR ps.stack IS DISTINCT FROM (s->>'startingStack')::bigint
        OR ps.status NOT IN ('sitting','sitting_out')
        OR (ps.status='sitting_out' AND s->>'status'<>'sitting_out')
        OR (s->>'stack')::bigint<0 OR (s->>'startingStack')::bigint<0
    )
    OR (SELECT sum((s->>'stack')::numeric)+COALESCE((p_state->>'pot')::numeric,0) <> sum((s->>'startingStack')::numeric)
        FROM jsonb_array_elements(p_state->'seats') s) THEN
    RETURN jsonb_build_object('outcome','rejected','detail','stale_or_invalid_starting_seats');
  END IF;
  IF v_hand_no <> COALESCE((SELECT max(hand_no) FROM public.online_poker_hands WHERE table_id=v_table_id),0)+1 THEN
    RETURN jsonb_build_object('outcome','rejected','detail','stale_hand_number');
  END IF;

  INSERT INTO public.online_poker_hands (
    id, table_id, hand_no, state_version, state_schema_version, engine_version,
    button_seat, street, board, pot, side_pots, to_act_seat, act_deadline, status, state
  ) VALUES (
    v_hand_id, v_table_id, v_hand_no, 0, v_schema_v, p_engine_version,
    v_button, p_state->>'street', COALESCE(p_state->'board', '[]'::jsonb),
    (p_state->>'pot')::bigint, COALESCE(p_state->'sidePots', '[]'::jsonb),
    (p_state->>'toAct')::int, p_act_deadline, p_state->>'status', p_state
  );

  -- Per-seat public facts (in-hand seats only).
  INSERT INTO public.online_poker_hand_seats (
    hand_id, seat_no, user_id, starting_stack, stack, committed, total_committed, status, revealed_cards
  )
  SELECT v_hand_id, (s->>'seat')::int, (s->>'playerId')::uuid,
         (s->>'startingStack')::bigint, (s->>'stack')::bigint,
         (s->>'committed')::bigint, (s->>'totalCommitted')::bigint,
         s->>'status',
         CASE WHEN s ? 'revealedCards' THEN s->'revealedCards' ELSE NULL END
  FROM jsonb_array_elements(p_state->'seats') AS s
  WHERE (s->>'status') IN ('active', 'folded', 'allin');

  -- Secrets: original deck (immutable / audit), live deck (resume), per-seat holes.
  INSERT INTO public.online_poker_hand_secrets (hand_id, kind, seat_no, cards) VALUES
    (v_hand_id, 'deck', NULL, p_deck),
    (v_hand_id, 'board_future', NULL, p_board_future);
  INSERT INTO public.online_poker_hand_secrets (hand_id, kind, seat_no, cards)
  SELECT v_hand_id, 'hole', (h->>'seat')::int, h->'cards'
  FROM jsonb_array_elements(p_holes) AS h;

  -- Initial events. The RPC is the single owner of per-hand seq: assign it from
  -- array order (the Edge passes {type, payload} only).
  INSERT INTO public.online_poker_hand_events (hand_id, event_seq, type, payload)
  SELECT v_hand_id, (t.ord - 1)::int, t.e->>'type', COALESCE(t.e->'payload', '{}'::jsonb)
  FROM jsonb_array_elements(p_events) WITH ORDINALITY AS t(e, ord);

  -- Forced payments can finish a hand inside createHand. No submit-action RPC
  -- follows that path, so settle its seats here while the same row locks are held.
  IF p_state->>'status'='complete' THEN
    UPDATE public.online_poker_seats ps SET stack=(s->>'stack')::bigint
    FROM jsonb_array_elements(p_state->'seats') s
    WHERE ps.table_id=v_table_id AND ps.seat_no=(s->>'seat')::int
      AND ps.user_id=(s->>'playerId')::uuid AND s->>'status' IN ('active','folded','allin');
  END IF;

  RETURN jsonb_build_object('outcome', 'ok', 'hand_id', v_hand_id, 'state_version', 0);
END;
$function$;
-- Canonical entries become closed online seats without any wallet conversion.
CREATE TABLE online_tournament_private.seat_bindings_v1 (
  entry_id uuid PRIMARY KEY REFERENCES online_tournament_private.entries_v1(entry_id),
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  seat_no integer NOT NULL CHECK(seat_no BETWEEN 1 AND 10),
  entry_epoch bigint NOT NULL DEFAULT 1 CHECK(entry_epoch>0),
  UNIQUE(online_table_id,seat_no)
);
CREATE TABLE online_tournament_private.table_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL UNIQUE REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  payload jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
-- Transaction-local capability, never supplied by a client or a session GUC.
-- Only the checked SECURITY DEFINER entry point can seed bound seats.
CREATE TABLE online_tournament_private.write_contexts_v1 (
  transaction_id bigint NOT NULL,
  backend_pid integer NOT NULL,
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  operation text NOT NULL CHECK(operation='seed'),
  PRIMARY KEY(transaction_id,backend_pid,online_table_id)
);
ALTER TABLE online_tournament_private.seat_bindings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.table_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.write_contexts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.seat_bindings_v1,online_tournament_private.table_requests_v1,online_tournament_private.write_contexts_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER table_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.table_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE OR REPLACE FUNCTION online_tournament_private.guard_bound_write_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old_table uuid;v_new_table uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_old_table:=OLD.id;ELSE v_old_table:=OLD.table_id;END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_new_table:=NEW.id;ELSE v_new_table:=NEW.table_id;END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id IN(v_old_table,v_new_table))THEN
    IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='INSERT' THEN
      IF EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 s ON s.online_table_id=w.online_table_id AND s.seat_no=NEW.seat_no
        JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
        JOIN online_tournament_private.table_bindings_v1 t ON t.online_table_id=w.online_table_id AND t.tournament_id=e.tournament_id
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.online_table_id=NEW.table_id AND w.operation='seed'
          AND e.player_id=NEW.user_id AND e.initial_stack=NEW.stack AND NEW.status='sitting')THEN RETURN NEW;END IF;
    END IF;
    IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='UPDATE' THEN
      IF (to_jsonb(NEW)-'last_seen_at')=(to_jsonb(OLD)-'last_seen_at')AND OLD.user_id=auth.uid()
        AND online_tournament_private.can_read_table_v1(OLD.table_id) THEN RETURN NEW;END IF;
    END IF;
    RAISE EXCEPTION 'tournament_runtime_requires_controlled_writer' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.op_tournament_open_tables_v1(p_tournament_id uuid,p_layout jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_runtime online_tournament_private.runtimes_v1%ROWTYPE;
  v_prior online_tournament_private.table_requests_v1%ROWTYPE;v_payload jsonb;v_item jsonb;
  v_entry_count integer;v_group integer;v_table uuid;v_tables jsonb:='[]';v_level jsonb;v_receipt jsonb;
BEGIN
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_tables:'||v_actor::text||':'||p_request_id::text,0));
  v_payload:=jsonb_build_object('tournamentId',p_tournament_id,'layout',p_layout);
  SELECT * INTO v_prior FROM online_tournament_private.table_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM online_tournament_private.table_requests_v1 WHERE tournament_id=p_tournament_id) THEN
    RAISE EXCEPTION 'tournament_runtime_tables_already_prepared' USING ERRCODE='23505';END IF;
  IF v_runtime.phase<>'prepared' OR v_runtime.rules->>'engineVersion'<>'ge-1.7' THEN
    RAISE EXCEPTION 'tournament_runtime_phase_or_engine_invalid' USING ERRCODE='23514';END IF;
  SELECT count(*)INTO v_entry_count FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id;
  IF p_layout IS NULL OR jsonb_typeof(p_layout)<>'array' OR pg_column_size(p_layout)>1048576 THEN
    RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
  IF jsonb_array_length(p_layout)<>v_entry_count THEN RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_layout)LOOP
    IF jsonb_typeof(v_item)<>'object' THEN RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
    IF (SELECT count(*)FROM jsonb_object_keys(v_item))<>3 OR NOT(v_item ?& ARRAY['entryId','table','seat'])
      OR jsonb_typeof(v_item->'entryId')<>'string'
      OR jsonb_typeof(v_item->'table')<>'number' OR coalesce(v_item->>'table','')!~'^[1-9][0-9]{0,2}$'
      OR jsonb_typeof(v_item->'seat')<>'number' OR coalesce(v_item->>'seat','')!~'^[1-9][0-9]?$' THEN
      RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
    IF (v_item->>'table')::int>128 OR (v_item->>'seat')::int>(v_runtime.rules->>'maxSeats')::int
      OR NOT EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 e WHERE e.entry_id=(v_item->>'entryId')::uuid AND e.tournament_id=p_tournament_id)THEN
      RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
  END LOOP;
  IF (SELECT count(DISTINCT x->>'entryId')FROM jsonb_array_elements(p_layout)x)<>v_entry_count
    OR (SELECT count(DISTINCT(x->>'table',x->>'seat'))FROM jsonb_array_elements(p_layout)x)<>v_entry_count
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_layout)x GROUP BY x->>'table' HAVING count(*)<2)
    OR (SELECT max((x->>'table')::int)<>count(DISTINCT x->>'table')FROM jsonb_array_elements(p_layout)x)THEN
    RAISE EXCEPTION 'tournament_runtime_layout_invalid' USING ERRCODE='22023';END IF;
  -- Lock current canonical rows before validating; no copied paid/seat flag is authority.
  PERFORM 1 FROM online_tournament_private.entries_v1 s JOIN public.tournament_entries e ON e.id=s.entry_id
    JOIN public.tournament_registrations r ON r.id=s.registration_id WHERE s.tournament_id=p_tournament_id ORDER BY e.id FOR SHARE OF e,r;
  IF (SELECT count(*)FROM online_tournament_private.entries_v1 s
      JOIN public.tournament_entries e ON e.id=s.entry_id AND e.player_id=s.player_id AND e.registration_id=s.registration_id AND e.tournament_id=s.tournament_id
      JOIN public.tournament_registrations r ON r.id=s.registration_id AND r.player_id=s.player_id AND r.tournament_id=s.tournament_id AND r.club_id=v_runtime.club_id
      WHERE s.tournament_id=p_tournament_id AND e.status IN('registered','seated')AND e.current_stack=s.initial_stack
        AND r.status='confirmed'AND(r.total_pay=0 OR r.cashier_paid_at IS NOT NULL))<>v_entry_count
    OR EXISTS(SELECT 1 FROM public.tournament_hands WHERE tournament_id=p_tournament_id)
    OR NOT EXISTS(SELECT 1 FROM public.tournaments WHERE id=p_tournament_id AND club_id=v_runtime.club_id AND live_status='registering')THEN
    RAISE EXCEPTION 'tournament_runtime_entry_source_changed' USING ERRCODE='23514';END IF;
  SELECT value INTO v_level FROM jsonb_array_elements(v_runtime.rules->'levels')WITH ORDINALITY v(value,ord)WHERE NOT(value->>'isBreak')::boolean ORDER BY ord LIMIT 1;
  IF v_level IS NULL THEN RAISE EXCEPTION 'tournament_runtime_rules_invalid' USING ERRCODE='22023';END IF;
  FOR v_group IN SELECT DISTINCT(x->>'table')::int FROM jsonb_array_elements(p_layout)x ORDER BY 1 LOOP
    v_table:=gen_random_uuid();
    INSERT INTO public.online_poker_tables(id,club_id,name,max_seats,sb,bb,min_buyin,max_buyin,starting_stack_default,status,created_by)
      VALUES(v_table,v_runtime.club_id,'Tournament '||p_tournament_id::text||' / '||v_group,(v_runtime.rules->>'maxSeats')::int,
        (v_level->>'smallBlind')::bigint,(v_level->>'bigBlind')::bigint,0,0,v_runtime.starting_stack,'open',v_actor);
    INSERT INTO online_tournament_private.table_bindings_v1(online_table_id,tournament_id)VALUES(v_table,p_tournament_id);
    INSERT INTO online_tournament_private.seat_bindings_v1(entry_id,online_table_id,seat_no)
      SELECT(x->>'entryId')::uuid,v_table,(x->>'seat')::int FROM jsonb_array_elements(p_layout)x WHERE(x->>'table')::int=v_group;
    INSERT INTO online_tournament_private.write_contexts_v1 VALUES(txid_current(),pg_backend_pid(),v_table,'seed');
    INSERT INTO public.online_poker_seats(table_id,seat_no,user_id,stack,status)
      SELECT v_table,s.seat_no,e.player_id,e.initial_stack,'sitting'FROM online_tournament_private.seat_bindings_v1 s
        JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id WHERE s.online_table_id=v_table;
    DELETE FROM online_tournament_private.write_contexts_v1 WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND online_table_id=v_table;
    v_tables:=v_tables||jsonb_build_array(jsonb_build_object('table',v_group,'tableId',v_table,'tableEpoch',1));
  END LOOP;
  v_receipt:=jsonb_build_object('version',1,'status','tables_prepared','tournamentId',p_tournament_id,'runtimeEpoch',v_runtime.runtime_epoch,
    'actorId',v_actor,'requestId',p_request_id,'replayed',false,'tables',v_tables,'layout',p_layout,'entryCount',v_entry_count,'totalStack',(v_entry_count::bigint*v_runtime.starting_stack)::text);
  INSERT INTO online_tournament_private.table_requests_v1(actor_id,request_id,tournament_id,payload,receipt)VALUES(v_actor,p_request_id,p_tournament_id,v_payload,v_receipt);
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  RETURN v_receipt;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_open_tables_v1(uuid,jsonb,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_open_tables_v1(uuid,jsonb,uuid)TO authenticated;

-- A bounded server-clock lease fences every runner session, including a takeover
-- by the same human on another device. Claim receipts never renew on replay.
CREATE TABLE online_tournament_private.runner_leases_v1 (
  online_table_id uuid PRIMARY KEY REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  session_id uuid NOT NULL,
  runtime_epoch bigint NOT NULL CHECK(runtime_epoch>0),
  table_epoch bigint NOT NULL CHECK(table_epoch>0),
  lease_epoch bigint NOT NULL CHECK(lease_epoch>0),
  expires_at timestamptz NOT NULL,
  renewed_at timestamptz NOT NULL
);
CREATE TABLE online_tournament_private.runner_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  payload jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.runner_leases_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.runner_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.runner_leases_v1,online_tournament_private.runner_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER runner_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.runner_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.lock_table_scope_v1(p_actor uuid,p_table_id uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE v_tour uuid;v_club uuid;
BEGIN
  SELECT b.tournament_id,r.club_id INTO v_tour,v_club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,v_tour,v_club);
  -- All controlled writers use runtime -> binding -> lease -> hand/seats.
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=v_tour FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id AND tournament_id=v_tour FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.online_poker_tables t WHERE t.id=p_table_id AND t.club_id=v_club)THEN
    RAISE EXCEPTION 'tournament_runtime_source_scope_changed' USING ERRCODE='42501';END IF;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,v_tour,v_club);
  RETURN v_tour;
END $$;

CREATE FUNCTION public.op_tournament_claim_runner_v1(p_table_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_expected_lease_epoch bigint,p_takeover_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_tour uuid;v_runtime online_tournament_private.runtimes_v1%ROWTYPE;
  v_binding online_tournament_private.table_bindings_v1%ROWTYPE;v_lease online_tournament_private.runner_leases_v1%ROWTYPE;
  v_prior online_tournament_private.runner_requests_v1%ROWTYPE;v_payload jsonb;v_receipt jsonb;v_now timestamptz;v_epoch bigint;v_current boolean;
BEGIN
  v_tour:=online_tournament_private.lock_table_scope_v1(v_actor,p_table_id);
  IF p_session_id IS NULL OR p_request_id IS NULL OR p_runtime_epoch IS NULL OR p_table_epoch IS NULL
    OR p_runtime_epoch<1 OR p_table_epoch<1 OR length(coalesce(p_takeover_reason,''))>500 THEN
    RAISE EXCEPTION 'tournament_runtime_runner_intent_invalid' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_runner:'||v_actor::text||':'||p_request_id::text,0));
  v_payload:=jsonb_build_object('tableId',p_table_id,'sessionId',p_session_id,'runtimeEpoch',p_runtime_epoch,'tableEpoch',p_table_epoch,
    'expectedLeaseEpoch',p_expected_lease_epoch,'takeoverReason',p_takeover_reason);
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=v_tour;
  SELECT * INTO v_binding FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id;
  SELECT * INTO v_lease FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=p_table_id FOR UPDATE;
  SELECT * INTO v_prior FROM online_tournament_private.runner_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.lock_table_scope_v1(v_actor,p_table_id);
    v_current:=coalesce(v_lease.actor_id=v_actor AND v_lease.session_id=p_session_id
      AND v_lease.lease_epoch=(v_prior.receipt->>'leaseEpoch')::bigint AND v_lease.runtime_epoch=v_runtime.runtime_epoch
      AND v_lease.table_epoch=v_binding.table_epoch AND v_lease.expires_at>clock_timestamp()AND v_runtime.phase<>'complete',false);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true,'current',v_current,'currentLeaseEpoch',v_lease.lease_epoch,'currentExpiresAt',v_lease.expires_at);
  END IF;
  IF v_runtime.runtime_epoch<>p_runtime_epoch OR v_binding.table_epoch<>p_table_epoch OR v_runtime.phase='complete' THEN
    RAISE EXCEPTION 'tournament_runtime_runner_epoch_stale' USING ERRCODE='40001';END IF;
  IF v_lease.lease_epoch IS DISTINCT FROM p_expected_lease_epoch THEN
    RAISE EXCEPTION 'tournament_runtime_lease_epoch_stale' USING ERRCODE='40001';END IF;
  v_now:=clock_timestamp();
  IF v_lease.expires_at>v_now AND(v_lease.actor_id<>v_actor OR v_lease.session_id<>p_session_id)
    AND length(btrim(coalesce(p_takeover_reason,'')))<5 THEN
    RAISE EXCEPTION 'tournament_runtime_runner_busy_reason_required' USING ERRCODE='55006';END IF;
  v_epoch:=CASE WHEN v_lease.expires_at>v_now AND v_lease.actor_id=v_actor AND v_lease.session_id=p_session_id
      AND v_lease.runtime_epoch=p_runtime_epoch AND v_lease.table_epoch=p_table_epoch THEN v_lease.lease_epoch ELSE coalesce(v_lease.lease_epoch,0)+1 END;
  INSERT INTO online_tournament_private.runner_leases_v1(online_table_id,actor_id,session_id,runtime_epoch,table_epoch,lease_epoch,expires_at,renewed_at)
    VALUES(p_table_id,v_actor,p_session_id,p_runtime_epoch,p_table_epoch,v_epoch,v_now+interval'30 seconds',v_now)
    ON CONFLICT(online_table_id)DO UPDATE SET actor_id=excluded.actor_id,session_id=excluded.session_id,runtime_epoch=excluded.runtime_epoch,
      table_epoch=excluded.table_epoch,lease_epoch=excluded.lease_epoch,expires_at=excluded.expires_at,renewed_at=excluded.renewed_at;
  v_receipt:=jsonb_build_object('version',1,'status','runner_claimed','tableId',p_table_id,'tournamentId',v_tour,'actorId',v_actor,'sessionId',p_session_id,
    'requestId',p_request_id,'runtimeEpoch',p_runtime_epoch,'tableEpoch',p_table_epoch,'leaseEpoch',v_epoch,'expiresAt',v_now+interval'30 seconds','replayed',false,
    'current',true,'currentLeaseEpoch',v_epoch,'currentExpiresAt',v_now+interval'30 seconds');
  INSERT INTO online_tournament_private.runner_requests_v1(actor_id,request_id,online_table_id,payload,receipt)VALUES(v_actor,p_request_id,p_table_id,v_payload,v_receipt);
  PERFORM online_tournament_private.lock_table_scope_v1(v_actor,p_table_id);
  IF clock_timestamp()>=v_now+interval'30 seconds' THEN RAISE EXCEPTION 'tournament_runtime_lease_expired' USING ERRCODE='40001';END IF;
  RETURN v_receipt;
END $$;

CREATE FUNCTION online_tournament_private.assert_runner_v1(p_actor uuid,p_table_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_lease_epoch bigint)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE v_tour uuid;v_lease online_tournament_private.runner_leases_v1%ROWTYPE;v_runtime_epoch bigint;v_table_epoch bigint;
BEGIN
  v_tour:=online_tournament_private.lock_table_scope_v1(p_actor,p_table_id);
  SELECT runtime_epoch INTO v_runtime_epoch FROM online_tournament_private.runtimes_v1 WHERE tournament_id=v_tour;
  SELECT table_epoch INTO v_table_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id;
  SELECT * INTO v_lease FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=p_table_id FOR UPDATE;
  IF NOT FOUND OR v_lease.actor_id IS DISTINCT FROM p_actor OR v_lease.session_id IS DISTINCT FROM p_session_id
    OR v_lease.runtime_epoch IS DISTINCT FROM p_runtime_epoch OR v_runtime_epoch IS DISTINCT FROM p_runtime_epoch
    OR v_lease.table_epoch IS DISTINCT FROM p_table_epoch OR v_table_epoch IS DISTINCT FROM p_table_epoch
    OR v_lease.lease_epoch IS DISTINCT FROM p_lease_epoch THEN
    RAISE EXCEPTION 'tournament_runtime_runner_epoch_stale' USING ERRCODE='40001';END IF;
  IF v_lease.expires_at<=clock_timestamp()THEN RAISE EXCEPTION 'tournament_runtime_lease_expired' USING ERRCODE='40001';END IF;
END $$;

-- Safe context only: this does not grant permission to persist a hand. The next
-- start/commit wrappers must assert the same lease again after their own waits.
CREATE FUNCTION public.op_tournament_runner_context_v1(p_table_id uuid,p_actor_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_lease_epoch bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_context jsonb;
BEGIN
  PERFORM online_tournament_private.assert_runner_v1(p_actor_id,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
  SELECT jsonb_build_object('version',1,'tableId',p_table_id,'tournamentId',r.tournament_id,'phase',r.phase,'rules',r.rules,
    'runtimeEpoch',r.runtime_epoch,'tableEpoch',b.table_epoch,'leaseEpoch',l.lease_epoch,'leaseExpiresAt',l.expires_at,
    'seats',(SELECT jsonb_agg(jsonb_build_object('entryId',s.entry_id,'entryEpoch',s.entry_epoch,'seat',s.seat_no,'playerId',e.player_id,'stack',ps.stack::text)ORDER BY s.seat_no)
      FROM online_tournament_private.seat_bindings_v1 s JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=s.online_table_id AND ps.seat_no=s.seat_no AND ps.user_id=e.player_id WHERE s.online_table_id=p_table_id))
    INTO v_context FROM online_tournament_private.table_bindings_v1 b JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id
      JOIN online_tournament_private.runner_leases_v1 l ON l.online_table_id=b.online_table_id WHERE b.online_table_id=p_table_id;
  PERFORM online_tournament_private.assert_runner_v1(p_actor_id,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
  RETURN v_context;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA online_tournament_private FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION online_tournament_private.can_read_table_v1(uuid),online_tournament_private.can_read_hand_v1(uuid)TO anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_claim_runner_v1(uuid,uuid,bigint,bigint,bigint,text,uuid),public.op_tournament_runner_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_claim_runner_v1(uuid,uuid,bigint,bigint,bigint,text,uuid)TO authenticated;
GRANT EXECUTE ON FUNCTION public.op_tournament_runner_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)TO service_role;
COMMIT;
