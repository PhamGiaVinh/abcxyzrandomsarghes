-- WIP result bridge over frozen390/391. Isolated TEST qualification only.
BEGIN;
CREATE TABLE online_tournament_private.result_cases_v1(
  case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL UNIQUE REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  round_no bigint NOT NULL,runtime_epoch bigint NOT NULL,
  ticket_total int NOT NULL,survivor_count int NOT NULL,needs_td boolean NOT NULL,
  survivors jsonb NOT NULL,candidates jsonb NOT NULL,evidence jsonb NOT NULL,evidence_digest text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(tournament_id,round_no)REFERENCES online_tournament_private.rounds_v1(tournament_id,round_no),
  CHECK(ticket_total>0 AND survivor_count>0 AND survivor_count<=ticket_total),
  CHECK(jsonb_typeof(survivors)='array'AND jsonb_typeof(candidates)='array'),
  CHECK(evidence_digest~'^[0-9a-f]{32}$')
);
CREATE TABLE online_tournament_private.result_requests_v1(
  actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  operation text NOT NULL CHECK(operation IN('review','lock','close','issue','correction','correction_hold')),
  payload jsonb NOT NULL,receipt jsonb NOT NULL,PRIMARY KEY(actor_id,request_id)
);
CREATE TABLE online_tournament_private.result_contexts_v1(
  transaction_id bigint NOT NULL,backend_pid int NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  case_id uuid NOT NULL REFERENCES online_tournament_private.result_cases_v1(case_id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  operation text NOT NULL CHECK(operation IN('pause','finish','close')),
  result_revision bigint,paused_at timestamptz,
  PRIMARY KEY(transaction_id,backend_pid,tournament_id),
  CHECK(operation<>'pause'OR paused_at IS NOT NULL)
);
ALTER TABLE online_tournament_private.result_cases_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.result_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.result_contexts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.result_cases_v1,online_tournament_private.result_requests_v1,
  online_tournament_private.result_contexts_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER result_case_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.result_cases_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER result_request_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.result_requests_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.result_clock_actor_v1(p_tournament_id uuid,p_paused_at timestamptz)
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE actor uuid;
BEGIN
  SELECT ctx.actor_id INTO actor FROM online_tournament_private.result_contexts_v1 ctx
    JOIN online_tournament_private.result_cases_v1 c ON c.case_id=ctx.case_id AND c.tournament_id=ctx.tournament_id
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=c.tournament_id AND r.runtime_epoch=c.runtime_epoch
    WHERE ctx.transaction_id=txid_current()AND ctx.backend_pid=pg_backend_pid()AND ctx.tournament_id=p_tournament_id
      AND ctx.operation='pause'AND ctx.paused_at=p_paused_at AND r.phase='awaiting_td';
  RETURN coalesce(actor,auth.uid());
END $$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_clock_v1()'::regprocedure))
  IS DISTINCT FROM '2665f623d303c5e5edf17cec30999800'THEN RAISE EXCEPTION 'tournament_result_clock_guard_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_clock_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rt online_tournament_private.runtimes_v1%ROWTYPE;actor uuid;internal_pause boolean;
BEGIN
  SELECT r.* INTO rt FROM online_tournament_private.runtimes_v1 r
    JOIN online_tournament_private.lifecycles_v1 l ON l.tournament_id=r.tournament_id WHERE r.tournament_id=OLD.id;
  IF NOT FOUND THEN RETURN NEW;END IF;
  actor:=online_tournament_private.result_clock_actor_v1(OLD.id,NEW.clock_paused_at);
  PERFORM online_tournament_private.assert_scope_v1(actor,OLD.id,rt.club_id);
  internal_pause:=EXISTS(SELECT 1 FROM online_tournament_private.result_contexts_v1 ctx
    WHERE ctx.transaction_id=txid_current()AND ctx.backend_pid=pg_backend_pid()AND ctx.tournament_id=OLD.id
      AND ctx.actor_id=actor AND ctx.operation='pause'AND ctx.paused_at=NEW.clock_paused_at);
  IF NEW.club_id IS DISTINCT FROM rt.club_id OR NEW.clock_started_at IS NULL
    OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(rt.rules->'levels')l WHERE(l->>'level')::int=NEW.current_level)THEN
    RAISE EXCEPTION 'tournament_runtime_clock_transition_invalid' USING ERRCODE='23514';END IF;
  IF internal_pause THEN
    IF ROW(NEW.current_level,NEW.clock_started_at,NEW.pause_accumulated)IS DISTINCT FROM
       ROW(OLD.current_level,OLD.clock_started_at,OLD.pause_accumulated)OR OLD.clock_paused_at IS NOT NULL THEN
      RAISE EXCEPTION 'tournament_result_pause_invalid' USING ERRCODE='23514';END IF;
  ELSIF rt.phase IN('awaiting_td','complete')AND ROW(NEW.current_level,NEW.clock_started_at,NEW.clock_paused_at,NEW.pause_accumulated)
    IS DISTINCT FROM ROW(OLD.current_level,OLD.clock_started_at,OLD.clock_paused_at,OLD.pause_accumulated)THEN
    RAISE EXCEPTION 'tournament_result_clock_frozen' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.sync_clock_phase_v1()'::regprocedure))
  IS DISTINCT FROM '1ebc0198a0393b82b90d72c0d8f163f3'THEN RAISE EXCEPTION 'tournament_result_clock_sync_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.sync_clock_phase_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid;actor uuid;
BEGIN
  SELECT r.club_id INTO club FROM online_tournament_private.runtimes_v1 r
    JOIN online_tournament_private.lifecycles_v1 l ON l.tournament_id=r.tournament_id WHERE r.tournament_id=NEW.id;
  IF NOT FOUND THEN RETURN NEW;END IF;
  actor:=online_tournament_private.result_clock_actor_v1(NEW.id,NEW.clock_paused_at);
  PERFORM online_tournament_private.assert_scope_v1(actor,NEW.id,club);
  UPDATE online_tournament_private.runtimes_v1 SET phase=CASE WHEN NEW.clock_paused_at IS NULL THEN 'running'ELSE 'paused'END
    WHERE tournament_id=NEW.id AND phase IN('running','paused');
  PERFORM online_tournament_private.assert_scope_v1(actor,NEW.id,club);
  RETURN NEW;
END $$;

CREATE FUNCTION online_tournament_private.review_round_v1(p_actor uuid,p_tournament_id uuid,p_runtime_epoch bigint,p_round_no bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE rt online_tournament_private.runtimes_v1%ROWTYPE;rd online_tournament_private.rounds_v1%ROWTYPE;
  c online_tournament_private.result_cases_v1%ROWTYPE;life online_tournament_private.lifecycles_v1%ROWTYPE;
  survivors jsonb;candidates jsonb;proof jsonb;clock_before jsonb;alive int;tickets int;stamp timestamptz;
BEGIN
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  IF rt.runtime_epoch IS DISTINCT FROM p_runtime_epoch THEN RAISE EXCEPTION 'tournament_result_epoch_stale' USING ERRCODE='40001';END IF;
  SELECT * INTO c FROM online_tournament_private.result_cases_v1 WHERE tournament_id=p_tournament_id;
  IF FOUND THEN
    IF c.round_no IS DISTINCT FROM p_round_no THEN RAISE EXCEPTION 'tournament_result_round_stale' USING ERRCODE='40001';END IF;
  ELSE
    IF p_round_no IS NULL OR p_round_no IS DISTINCT FROM(SELECT max(round_no)FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id)THEN
      RAISE EXCEPTION 'tournament_result_round_stale' USING ERRCODE='40001';END IF;
    SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id AND round_no=p_round_no;
    IF rd.state IS DISTINCT FROM 'complete'OR NOT EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1
        WHERE tournament_id=p_tournament_id AND round_no=p_round_no)
      OR EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1 m
        LEFT JOIN online_tournament_private.settlements_v1 s ON s.hand_id=m.hand_id
        LEFT JOIN public.online_poker_hands h ON h.id=m.hand_id
        WHERE m.tournament_id=p_tournament_id AND m.round_no=p_round_no
          AND(m.state<>'complete'OR s.hand_id IS NULL OR h.status IS DISTINCT FROM 'complete'))THEN
      RAISE EXCEPTION 'tournament_result_round_incomplete' USING ERRCODE='55000';END IF;
    IF rt.phase NOT IN('running','paused','awaiting_td')THEN RAISE EXCEPTION 'tournament_result_phase_invalid' USING ERRCODE='55000';END IF;
    SELECT * INTO life FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id;
    tickets:=(life.funding_snapshot->>'ticket_total')::int;
    IF tickets IS NULL OR tickets<1 THEN RAISE EXCEPTION 'tournament_result_funding_missing' USING ERRCODE='23514';END IF;
    PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
    IF EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 saved
      LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
      LEFT JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
      LEFT JOIN public.tournament_entries e ON e.id=saved.entry_id
      LEFT JOIN public.tournament_seats physical ON physical.id=e.seat_id
      LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
      WHERE saved.tournament_id=p_tournament_id AND(ps.user_id IS DISTINCT FROM saved.player_id
        OR e.player_id IS DISTINCT FROM saved.player_id OR reg.status IS DISTINCT FROM 'confirmed'
        OR e.current_stack IS DISTINCT FROM ps.stack OR physical.chip_count IS DISTINCT FROM ps.stack
        OR physical.entry_id IS DISTINCT FROM e.id OR ps.stack<0 OR ps.status IS DISTINCT FROM 'sitting'
        OR(ps.stack>0 AND(e.status IS DISTINCT FROM 'seated'OR physical.is_active IS DISTINCT FROM true))
        OR(ps.stack=0 AND(e.status IS DISTINCT FROM 'busted'OR physical.is_active IS DISTINCT FROM false OR e.busted_at IS NULL))))THEN
      RAISE EXCEPTION 'tournament_result_canonical_drift' USING ERRCODE='23514';END IF;
    IF(SELECT sum(ps.stack)FROM online_tournament_private.entries_v1 saved
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
      WHERE saved.tournament_id=p_tournament_id)IS DISTINCT FROM
      (SELECT sum(initial_stack)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
      RAISE EXCEPTION 'tournament_result_conservation' USING ERRCODE='23514';END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('entryId',b.entry_id,'entryEpoch',b.entry_epoch::text,
      'playerId',saved.player_id,'tableId',b.online_table_id,'seat',b.seat_no,'stack',ps.stack::text)ORDER BY b.entry_id),'[]'::jsonb)
      INTO survivors FROM online_tournament_private.entries_v1 saved
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
      WHERE saved.tournament_id=p_tournament_id AND ps.stack>0;
    alive:=jsonb_array_length(survivors);
    IF alive>tickets THEN RETURN jsonb_build_object('version',1,'status','continue','tournamentId',p_tournament_id,
      'roundNo',p_round_no::text,'survivorCount',alive,'ticketTotal',tickets);END IF;
    SELECT coalesce(jsonb_agg(s||jsonb_build_object('handId',settled.hand_id,'tableId',settled.online_table_id)
      ORDER BY s->>'entryId'),'[]'::jsonb)INTO candidates
      FROM online_tournament_private.settlements_v1 settled CROSS JOIN LATERAL jsonb_array_elements(settled.seats)s
      WHERE settled.tournament_id=p_tournament_id AND settled.round_no=p_round_no AND(s->>'finalStack')::bigint=0;
    IF alive<1 OR jsonb_array_length(candidates)<tickets-alive THEN RAISE EXCEPTION 'tournament_result_candidates_missing' USING ERRCODE='23514';END IF;
    SELECT jsonb_build_object('level',rd.level,'fundingDigest',life.funding_digest,
      'roundTables',jsonb_agg(jsonb_build_object('tableId',m.online_table_id,'tableEpoch',m.table_epoch::text,
        'handId',m.hand_id,'startingSeats',m.starting_seats,'settledSeats',s.seats)ORDER BY m.online_table_id))
      INTO proof FROM online_tournament_private.round_tables_v1 m JOIN online_tournament_private.settlements_v1 s ON s.hand_id=m.hand_id
      WHERE m.tournament_id=p_tournament_id AND m.round_no=p_round_no;
    clock_before:=public.get_tournament_clock(p_tournament_id);
    INSERT INTO online_tournament_private.result_cases_v1(tournament_id,round_no,runtime_epoch,ticket_total,survivor_count,
      needs_td,survivors,candidates,evidence,evidence_digest,created_by)
      VALUES(p_tournament_id,p_round_no,p_runtime_epoch,tickets,alive,alive<tickets,survivors,candidates,proof,
        md5(jsonb_build_object('survivors',survivors,'candidates',candidates,'evidence',proof)::text),p_actor)RETURNING * INTO c;
    UPDATE online_tournament_private.runtimes_v1 SET phase='awaiting_td'WHERE tournament_id=p_tournament_id;
    IF clock_before->>'clock_paused_at'IS NULL THEN
      stamp:=clock_timestamp();
      INSERT INTO online_tournament_private.result_contexts_v1(transaction_id,backend_pid,tournament_id,case_id,actor_id,operation,paused_at)
        VALUES(txid_current(),pg_backend_pid(),p_tournament_id,c.case_id,p_actor,'pause',stamp);
      UPDATE public.tournaments SET clock_paused_at=stamp,updated_at=stamp WHERE id=p_tournament_id;
      INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
        VALUES(rt.club_id,p_actor,'online_tournament_result_wait','tournament',p_tournament_id,
          jsonb_build_object('caseId',c.case_id,'roundNo',p_round_no::text,'needsTd',c.needs_td,'clockPausedAt',stamp));
      DELETE FROM online_tournament_private.result_contexts_v1
        WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
    END IF;
  END IF;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  RETURN jsonb_build_object('version',1,'status',CASE WHEN c.needs_td THEN 'awaiting_td'ELSE 'ready_for_result'END,
    'caseId',c.case_id,'tournamentId',c.tournament_id,'roundNo',c.round_no::text,'runtimeEpoch',c.runtime_epoch::text,
    'ticketTotal',c.ticket_total,'survivorCount',c.survivor_count,'needsTd',c.needs_td,
    'survivors',c.survivors,'candidates',c.candidates,'evidence',c.evidence,'evidenceDigest',c.evidence_digest);
END $$;

CREATE FUNCTION online_tournament_private.review_completed_round_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid;
BEGIN
  --391 records the completed round before inserting its final settlement. Wait
  --for that actual receipt so every table's frozen outcome is present.
  IF EXISTS(SELECT 1 FROM online_tournament_private.rounds_v1 rd
    WHERE rd.tournament_id=NEW.tournament_id AND rd.round_no=NEW.round_no AND rd.state='complete')THEN
    SELECT lease.actor_id INTO actor FROM online_tournament_private.write_contexts_v1 ctx
      JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=ctx.online_table_id AND m.hand_id=ctx.hand_id
      JOIN online_tournament_private.runner_leases_v1 lease ON lease.online_table_id=m.online_table_id
      WHERE ctx.transaction_id=txid_current()AND ctx.backend_pid=pg_backend_pid()AND ctx.operation IN('start','commit')
        AND m.tournament_id=NEW.tournament_id AND m.round_no=NEW.round_no AND m.hand_id=NEW.hand_id
        AND lease.runtime_epoch=(SELECT runtime_epoch FROM online_tournament_private.rounds_v1
          WHERE tournament_id=NEW.tournament_id AND round_no=NEW.round_no)
        AND lease.table_epoch=m.table_epoch AND lease.expires_at>clock_timestamp();
    IF actor IS NULL THEN RAISE EXCEPTION 'tournament_result_runner_context_missing' USING ERRCODE='42501';END IF;
    PERFORM online_tournament_private.review_round_v1(actor,NEW.tournament_id,
      (SELECT runtime_epoch FROM online_tournament_private.rounds_v1 WHERE tournament_id=NEW.tournament_id AND round_no=NEW.round_no),NEW.round_no);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER online_tournament_completed_round_v1 AFTER INSERT ON online_tournament_private.settlements_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.review_completed_round_v1();

CREATE FUNCTION public.op_tournament_review_round_v1(p_tournament_id uuid,p_runtime_epoch bigint,p_round_no bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;prior online_tournament_private.result_requests_v1%ROWTYPE;intent jsonb;proof jsonb;
BEGIN
  SELECT club_id INTO club FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'tournament_result_request_invalid' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'runtimeEpoch',p_runtime_epoch::text,'roundNo',p_round_no::text);
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'review'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  proof:=online_tournament_private.review_round_v1(actor,p_tournament_id,p_runtime_epoch,p_round_no)||jsonb_build_object('replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'review',intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  RETURN proof;
END $$;
CREATE FUNCTION public.op_get_tournament_result_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;proof jsonb;show_case boolean;issuance jsonb;
BEGIN
  SELECT club_id INTO club FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  show_case:=EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club AND c.owner_id=actor)OR public.is_club_floor(actor,club);
  IF coalesce(show_case,false)THEN PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  ELSE PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);END IF;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR SHARE;
  show_case:=EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club AND c.owner_id=actor)OR public.is_club_floor(actor,club);
  IF coalesce(show_case,false)THEN PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  ELSE PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);END IF;
  IF coalesce(show_case,false)AND EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id)THEN
    issuance:=public.satellite_get_issuance_v1(p_tournament_id);
  END IF;
  SELECT jsonb_build_object('version',1,'tournamentId',r.tournament_id,'runtimeEpoch',r.runtime_epoch::text,'phase',r.phase,
    'case',CASE WHEN coalesce(show_case,false)THEN to_jsonb(c)ELSE NULL END,'result',to_jsonb(locked),
    'closeReport',online_tournament_private.result_report_v1(p_tournament_id),
    'issued',EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id),'issuance',issuance,
    'corrections',online_tournament_private.result_correction_view_v1(p_tournament_id,coalesce(show_case,false)))
    INTO proof FROM online_tournament_private.runtimes_v1 r
    LEFT JOIN online_tournament_private.result_cases_v1 c ON c.tournament_id=r.tournament_id
    LEFT JOIN online_tournament_private.results_v1 locked ON locked.tournament_id=r.tournament_id WHERE r.tournament_id=p_tournament_id;
  IF coalesce(show_case,false)THEN PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  ELSE PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);END IF;
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.review_round_v1(uuid,uuid,bigint,bigint)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION online_tournament_private.result_clock_actor_v1(uuid,timestamptz),online_tournament_private.review_completed_round_v1()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_review_round_v1(uuid,bigint,bigint,uuid),public.op_get_tournament_result_v1(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_review_round_v1(uuid,bigint,bigint,uuid),public.op_get_tournament_result_v1(uuid)TO authenticated;
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure))
  IS DISTINCT FROM '255b62609a87e0b9a5ea53ad0d6851c6'THEN RAISE EXCEPTION 'tournament_result_start_source_drift';END IF;END $$;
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
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_start_round_stale' USING ERRCODE='40001';END IF;
  IF member.hand_id IS NOT NULL THEN
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('version',1,'status','already_started','handId',member.hand_id,'roundNo',rn::text,'replayed',false);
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
    RAISE EXCEPTION 'tournament_start_entry_stale' USING ERRCODE='40001';END IF;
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
  SELECT CASE WHEN p_state->>'toAct'IS NOT NULL THEN clock_timestamp()+make_interval(secs=>act_timeout_secs)END
    INTO deadline FROM public.online_poker_tables WHERE id=tab;
  INSERT INTO online_tournament_private.write_contexts_v1 VALUES(txid_current(),pg_backend_pid(),tab,'start',(p_state->'config'->>'handId')::uuid);
  result:=public.op_start_hand(p_state,p_deck,p_board_future,p_holes,p_events,rt.rules->>'engineVersion',deadline,actor);
  IF result->>'outcome'IS DISTINCT FROM 'ok'THEN RAISE EXCEPTION 'tournament_start_rejected: %',result USING ERRCODE='40001';END IF;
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

-- TD result lock and canonical finish.
CREATE TABLE online_tournament_private.results_v1(
  tournament_id uuid PRIMARY KEY REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  result_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
  case_id uuid NOT NULL REFERENCES online_tournament_private.result_cases_v1(case_id),
  runtime_epoch_before bigint NOT NULL,runtime_epoch_after bigint NOT NULL,
  ranked_entries jsonb NOT NULL,awards jsonb NOT NULL,reason text NOT NULL,
  locked_by uuid NOT NULL REFERENCES auth.users(id),locked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tournament_id,revision),CHECK(runtime_epoch_after=runtime_epoch_before+1),
  CHECK(jsonb_typeof(ranked_entries)='array'AND jsonb_typeof(awards)='array'),
  CHECK(length(btrim(reason))BETWEEN 5 AND 500)
);
ALTER TABLE online_tournament_private.results_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.results_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER result_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.results_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
ALTER TABLE online_tournament_private.result_contexts_v1 ADD CONSTRAINT result_context_revision_v1
  FOREIGN KEY(tournament_id,result_revision)REFERENCES online_tournament_private.results_v1(tournament_id,revision);
DO $$ BEGIN IF(SELECT md5(pg_get_constraintdef(oid))FROM pg_constraint
  WHERE conrelid='public.tournament_seats'::regclass AND conname='tournament_seats_status_check')
  IS DISTINCT FROM '6b653e70caefed51a27e2a2bfd3e71ff'THEN RAISE EXCEPTION 'tournament_result_seat_status_source_drift';END IF;END $$;
ALTER TABLE public.tournament_seats DROP CONSTRAINT tournament_seats_status_check;
ALTER TABLE public.tournament_seats ADD CONSTRAINT tournament_seats_status_check
  CHECK(status IN('active','moved','busted','cancelled','free_sit','bagged','finished'));

CREATE FUNCTION online_tournament_private.assert_result_close_actor_v1(p_actor uuid,p_tournament_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE club uuid;
BEGIN
  SELECT r.club_id INTO club FROM online_tournament_private.runtimes_v1 r
    JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id WHERE r.tournament_id=p_tournament_id;
  IF p_actor IS NULL OR club IS NULL OR NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club AND c.owner_id=p_actor)
    OR EXISTS(SELECT 1 FROM public.club_cashiers cc WHERE cc.club_id=club AND cc.user_id=p_actor))THEN
    RAISE EXCEPTION 'tournament_result_close_actor_not_allowed' USING ERRCODE='42501';END IF;
END $$;
CREATE FUNCTION online_tournament_private.has_result_context_v1(p_tournament_id uuid,p_operation text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE actor uuid;club uuid;
BEGIN
  SELECT ctx.actor_id,rt.club_id INTO actor,club FROM online_tournament_private.result_contexts_v1 ctx
    JOIN online_tournament_private.results_v1 r ON r.tournament_id=ctx.tournament_id AND r.revision=ctx.result_revision AND r.case_id=ctx.case_id
    JOIN online_tournament_private.runtimes_v1 rt ON rt.tournament_id=r.tournament_id
    WHERE ctx.transaction_id=txid_current()AND ctx.backend_pid=pg_backend_pid()AND ctx.tournament_id=p_tournament_id
      AND ctx.operation=p_operation;
  IF NOT FOUND THEN RETURN false;END IF;
  IF actor IS DISTINCT FROM auth.uid()THEN RAISE EXCEPTION 'tournament_result_context_actor_changed' USING ERRCODE='42501';END IF;
  IF p_operation='finish'THEN PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  ELSIF p_operation='close'THEN PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);
  ELSE RETURN false;END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.op_tournament_lock_result_v1(p_tournament_id uuid,p_case_id uuid,p_runtime_epoch bigint,
  p_ranked_entries jsonb,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();rt online_tournament_private.runtimes_v1%ROWTYPE;
  c online_tournament_private.result_cases_v1%ROWTYPE;r online_tournament_private.results_v1%ROWTYPE;
  prior online_tournament_private.result_requests_v1%ROWTYPE;intent jsonb;ranks jsonb;ranked jsonb;awards jsonb;
  entry_count int;tables jsonb:='[]'::jsonb;tt record;closed jsonb;proof jsonb;stamp timestamptz:=clock_timestamp();
BEGIN
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  IF p_request_id IS NULL OR p_case_id IS NULL OR p_runtime_epoch IS NULL OR p_reason IS NULL
    OR length(btrim(p_reason))NOT BETWEEN 5 AND 500 OR jsonb_typeof(p_ranked_entries)IS DISTINCT FROM 'array'
    OR pg_column_size(p_ranked_entries)>1048576 THEN RAISE EXCEPTION 'tournament_result_lock_invalid' USING ERRCODE='22023';END IF;
  ranks:=online_tournament_private.normalize_result_ranks_v1(p_tournament_id,p_ranked_entries);
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'caseId',p_case_id,'runtimeEpoch',p_runtime_epoch::text,
    'ranks',ranks,'reason',btrim(p_reason));
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'lock'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_result_already_locked' USING ERRCODE='23505';END IF;
  SELECT * INTO c FROM online_tournament_private.result_cases_v1 WHERE tournament_id=p_tournament_id AND case_id=p_case_id;
  IF NOT FOUND OR c.runtime_epoch IS DISTINCT FROM p_runtime_epoch OR rt.runtime_epoch IS DISTINCT FROM p_runtime_epoch
    OR rt.phase<>'awaiting_td'THEN RAISE EXCEPTION 'tournament_result_case_stale' USING ERRCODE='40001';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(c.survivors)s WHERE NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(ranks)rank WHERE rank->>'entryId'=s->>'entryId'AND(rank->>'position')::int<=c.survivor_count))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(ranks)rank WHERE(rank->>'position')::int>c.survivor_count
      AND(rank->>'position')::int<=c.ticket_total AND NOT EXISTS(
        SELECT 1 FROM jsonb_array_elements(c.candidates)candidate WHERE candidate->>'entryId'=rank->>'entryId'))THEN
    RAISE EXCEPTION 'tournament_result_winner_not_eligible' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournament_entries e JOIN online_tournament_private.entries_v1 saved ON saved.entry_id=e.id
    WHERE saved.tournament_id=p_tournament_id ORDER BY e.id FOR UPDATE OF e;
  IF EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 saved
    JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
    JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
    JOIN public.tournament_entries e ON e.id=saved.entry_id JOIN public.tournament_seats physical ON physical.id=e.seat_id
    JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    WHERE saved.tournament_id=p_tournament_id AND(e.current_stack IS DISTINCT FROM ps.stack
      OR e.player_id IS DISTINCT FROM saved.player_id OR reg.status<>'confirmed'OR physical.chip_count IS DISTINCT FROM e.current_stack
      OR(ps.stack>0 AND(e.status<>'seated'OR NOT physical.is_active))OR(ps.stack=0 AND(e.status<>'busted'OR physical.is_active))))THEN
    RAISE EXCEPTION 'tournament_result_canonical_drift' USING ERRCODE='23514';END IF;
  SELECT jsonb_agg(rank||jsonb_build_object('playerId',e.player_id,'finalStack',e.current_stack::text)
    ORDER BY(rank->>'position')::int)INTO ranked FROM jsonb_array_elements(ranks)rank
    JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid;
  SELECT jsonb_agg(jsonb_build_object('position',(award->>'position')::int,'playerId',rank->>'playerId',
    'ticketCount',(award->>'ticketCount')::int,'cashVnd',award->>'cashVnd')ORDER BY(award->>'position')::int)
    INTO awards FROM online_tournament_private.lifecycles_v1 l
    CROSS JOIN LATERAL jsonb_array_elements(l.funding_snapshot->'award_lines')award
    JOIN jsonb_array_elements(ranked)rank ON(rank->>'position')::int=(award->>'position')::int
    WHERE l.tournament_id=p_tournament_id;
  IF jsonb_array_length(awards)IS DISTINCT FROM(SELECT jsonb_array_length(funding_snapshot->'award_lines')
    FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_result_awards_invalid' USING ERRCODE='23514';END IF;
  INSERT INTO online_tournament_private.results_v1(tournament_id,case_id,runtime_epoch_before,runtime_epoch_after,ranked_entries,awards,reason,locked_by)
    VALUES(p_tournament_id,c.case_id,rt.runtime_epoch,rt.runtime_epoch+1,ranked,awards,btrim(p_reason),actor)RETURNING * INTO r;
  INSERT INTO online_tournament_private.result_contexts_v1(transaction_id,backend_pid,tournament_id,case_id,actor_id,operation,result_revision)
    VALUES(txid_current(),pg_backend_pid(),p_tournament_id,c.case_id,actor,'finish',r.revision);
  UPDATE public.tournament_entries e SET finished_place=(rank->>'position')::int,
    status=CASE WHEN e.current_stack>0 THEN 'finished'ELSE e.status END,updated_at=stamp
    FROM jsonb_array_elements(ranked)rank WHERE e.id=(rank->>'entryId')::uuid;
  UPDATE public.tournament_seats physical SET status='finished',is_active=false
    FROM public.tournament_entries e JOIN jsonb_array_elements(ranked)rank ON e.id=(rank->>'entryId')::uuid
    WHERE physical.id=e.seat_id AND physical.is_active AND e.current_stack>0;
  FOR tt IN SELECT t.id,s.revision FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
    WHERE t.tournament_id=p_tournament_id AND t.status='active'ORDER BY t.game_table_id LOOP
    closed:=public.close_tournament_table_v4(tt.id,tt.revision,md5('online-result:'||p_request_id::text||':'||tt.id::text)::uuid);
    IF(closed->>'ok')IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'tournament_result_table_close_failed: %',closed USING ERRCODE='55000';END IF;
    tables:=tables||jsonb_build_array(closed);
  END LOOP;
  UPDATE public.online_poker_tables t SET status='closed'FROM online_tournament_private.table_bindings_v1 b
    WHERE b.tournament_id=p_tournament_id AND t.id=b.online_table_id;
  UPDATE public.tournaments SET live_status='finished',players_remaining=0,updated_at=stamp WHERE id=p_tournament_id;
  UPDATE online_tournament_private.runtimes_v1 SET phase='complete',runtime_epoch=r.runtime_epoch_after WHERE tournament_id=p_tournament_id;
  DELETE FROM online_tournament_private.result_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
  proof:=jsonb_build_object('version',1,'status','result_locked','tournamentId',p_tournament_id,'caseId',c.case_id,
    'resultId',r.result_id,'resultRevision',r.revision::text,'runtimeEpoch',r.runtime_epoch_after::text,
    'rankedEntries',r.ranked_entries,'awards',r.awards,'reason',r.reason,'lockedBy',r.locked_by,'closedTables',tables,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'lock',intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_result_close_actor_v1(uuid,uuid),
  online_tournament_private.has_result_context_v1(uuid,text)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_lock_result_v1(uuid,uuid,bigint,jsonb,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_lock_result_v1(uuid,uuid,bigint,jsonb,text,uuid)TO authenticated;

-- Pinned canonical publication guards.
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_canonical_write_v1()'::regprocedure))IS DISTINCT FROM '0bafd59a8d95e4940ceb481d17a56ad7'THEN RAISE EXCEPTION 'tournament_result_finish_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_canonical_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_tour uuid;new_tour uuid;
BEGIN
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_entries'THEN
    IF (to_jsonb(NEW)-ARRAY['finished_place','status','updated_at'])=(to_jsonb(OLD)-ARRAY['finished_place','status','updated_at'])
      AND online_tournament_private.has_result_context_v1(OLD.tournament_id,'finish')AND EXISTS(
        SELECT 1 FROM online_tournament_private.results_v1 r CROSS JOIN LATERAL jsonb_array_elements(r.ranked_entries)rank
        WHERE r.tournament_id=OLD.tournament_id AND(rank->>'entryId')::uuid=OLD.id AND(rank->>'playerId')::uuid=OLD.player_id
          AND(rank->>'finalStack')::bigint=OLD.current_stack AND(rank->>'position')::int=NEW.finished_place
          AND OLD.status=CASE WHEN OLD.current_stack>0 THEN 'seated'ELSE 'busted'END
          AND NEW.status=CASE WHEN OLD.current_stack>0 THEN 'finished'ELSE OLD.status END)THEN RETURN NEW;END IF;
  END IF;
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_seats'THEN
    IF OLD.is_active AND NOT NEW.is_active AND NEW.status='finished'
      AND(to_jsonb(NEW)-ARRAY['status','is_active'])=(to_jsonb(OLD)-ARRAY['status','is_active'])
      AND online_tournament_private.has_result_context_v1(OLD.tournament_id,'finish')AND EXISTS(
        SELECT 1 FROM online_tournament_private.results_v1 r CROSS JOIN LATERAL jsonb_array_elements(r.ranked_entries)rank
        JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid
        WHERE r.tournament_id=OLD.tournament_id AND e.seat_id=OLD.id AND e.id=OLD.entry_id
          AND e.player_id=OLD.player_id AND e.status='finished'AND e.current_stack=OLD.chip_count
          AND(rank->>'finalStack')::bigint=OLD.chip_count AND OLD.chip_count>0)THEN RETURN NEW;END IF;
  END IF;
  IF TG_OP<>'INSERT'THEN old_tour:=OLD.tournament_id;END IF;
  IF TG_OP<>'DELETE'THEN new_tour:=NEW.tournament_id;END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 l WHERE l.tournament_id IN(old_tour,new_tour))THEN
    IF TG_OP='UPDATE'AND(to_jsonb(NEW)-'updated_at')=(to_jsonb(OLD)-'updated_at')THEN RETURN NEW;END IF;
    IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_entries'THEN
    IF (to_jsonb(NEW)-ARRAY['current_stack','status','busted_at','updated_at','bust_order'])=
      (to_jsonb(OLD)-ARRAY['current_stack','status','busted_at','updated_at','bust_order'])AND
      EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 b ON b.online_table_id=w.online_table_id AND b.entry_id=OLD.id
        JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=w.online_table_id AND m.hand_id=w.hand_id
        JOIN public.online_poker_hands h ON h.id=m.hand_id AND h.status='complete'
        JOIN public.online_poker_hand_seats hs ON hs.hand_id=h.id AND hs.seat_no=b.seat_no
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.operation IN('start','commit')
          AND hs.user_id=OLD.player_id AND hs.starting_stack=OLD.current_stack AND hs.stack=NEW.current_stack
          AND OLD.status='seated'AND((NEW.current_stack>0 AND NEW.status='seated'AND NEW.busted_at IS NOT DISTINCT FROM OLD.busted_at)
            OR(NEW.current_stack=0 AND NEW.status='busted'AND NEW.busted_at IS NOT NULL)))THEN RETURN NEW;END IF;
    END IF;
    IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_seats'THEN
    IF (to_jsonb(NEW)-ARRAY['chip_count','status','is_active'])=(to_jsonb(OLD)-ARRAY['chip_count','status','is_active'])AND
      EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 b ON b.online_table_id=w.online_table_id AND b.entry_id=OLD.entry_id
        JOIN public.tournament_entries e ON e.id=b.entry_id AND e.seat_id=OLD.id
        JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=w.online_table_id AND m.hand_id=w.hand_id
        JOIN public.online_poker_hands h ON h.id=m.hand_id AND h.status='complete'
        JOIN public.online_poker_hand_seats hs ON hs.hand_id=h.id AND hs.seat_no=b.seat_no
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.operation IN('start','commit')
          AND hs.user_id=OLD.player_id AND hs.starting_stack=OLD.chip_count AND hs.stack=NEW.chip_count
          AND OLD.is_active AND((NEW.chip_count>0 AND NEW.is_active AND NEW.status='active')
            OR(NEW.chip_count=0 AND NOT NEW.is_active AND NEW.status='busted')))THEN RETURN NEW;END IF;
    END IF;
    RAISE EXCEPTION 'tournament_runtime_requires_canonical_bridge' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE'THEN RETURN OLD;END IF;
  RETURN NEW;
END $function$;

DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_bound_write_v1()'::regprocedure))IS DISTINCT FROM '68d5342b0554d454e276e72656b9370a'THEN RAISE EXCEPTION 'tournament_result_finish_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_bound_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_old_table uuid;v_new_table uuid;
BEGIN
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='online_poker_tables'THEN
    IF NEW.status='closed'AND(to_jsonb(NEW)-'status')=(to_jsonb(OLD)-'status')AND EXISTS(
      SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id=OLD.id
        AND online_tournament_private.has_result_context_v1(b.tournament_id,'finish'))THEN RETURN NEW;END IF;
  END IF;
  IF TG_OP<>'INSERT' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_old_table:=OLD.id;ELSE v_old_table:=OLD.table_id;END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_new_table:=NEW.id;ELSE v_new_table:=NEW.table_id;END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id IN(v_old_table,v_new_table))THEN
    IF EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
      WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()
        AND w.online_table_id=v_new_table AND w.operation IN('start','commit')
        AND(TG_TABLE_NAME<>'online_poker_hands'OR w.hand_id=NEW.id))THEN
      IF TG_TABLE_NAME='online_poker_hands'AND(TG_OP='INSERT'OR(TG_OP='UPDATE'AND NEW.id=OLD.id AND NEW.table_id=OLD.table_id))THEN RETURN NEW;END IF;
      IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='UPDATE'AND NEW.table_id=OLD.table_id
        AND (to_jsonb(NEW)-ARRAY['stack','updated_at'])=(to_jsonb(OLD)-ARRAY['stack','updated_at'])
        AND NEW.stack>=0 THEN RETURN NEW;END IF;
    END IF;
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
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_close_write_v1()'::regprocedure))
  IS DISTINCT FROM '19dc8b3acf2986d7457bc1f57923d272'THEN RAISE EXCEPTION 'tournament_result_close_guard_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_close_write_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_tour uuid;new_tour uuid;r online_tournament_private.results_v1%ROWTYPE;plan public.satellite_award_plans%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='tournaments'THEN
    old_tour:=OLD.id;
    IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=old_tour)THEN
      IF TG_OP='DELETE'THEN RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';END IF;
      IF online_tournament_private.has_result_context_v1(old_tour,'finish')AND NEW.live_status='finished'
        AND NEW.players_remaining=0 AND(to_jsonb(NEW)-ARRAY['live_status','players_remaining','updated_at'])=
        (to_jsonb(OLD)-ARRAY['live_status','players_remaining','updated_at'])THEN RETURN NEW;END IF;
      IF online_tournament_private.has_result_context_v1(old_tour,'close')AND NEW.status='completed'
        AND(to_jsonb(NEW)-ARRAY['status','updated_at'])=(to_jsonb(OLD)-ARRAY['status','updated_at'])THEN RETURN NEW;END IF;
      IF NEW.status IS DISTINCT FROM OLD.status OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
        OR(NEW.live_status IN('completed','finished','cancelled')AND NEW.live_status IS DISTINCT FROM OLD.live_status)THEN
        RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';END IF;
    END IF;
  ELSE
    IF TG_OP<>'INSERT'THEN old_tour:=OLD.tournament_id;END IF;
    IF TG_OP<>'DELETE'THEN new_tour:=NEW.tournament_id;END IF;
    IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id IN(old_tour,new_tour))THEN
      IF TG_OP='INSERT'THEN
        IF online_tournament_private.has_result_context_v1(new_tour,'close')THEN
          SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=new_tour;
          SELECT * INTO plan FROM public.satellite_award_plans WHERE source_tournament_id=new_tour;
          NEW.detail:=coalesce(NEW.detail,'{}'::jsonb)||jsonb_build_object('onlineTournamentResult',
            jsonb_build_object('resultId',r.result_id,'revision',r.revision::text,'caseId',r.case_id,
              'ticketTotal',plan.ticket_total,'awardLiabilityVnd',plan.total_liability_vnd::text,
              'sourcePoolVnd',plan.source_pool_vnd::text,'sourceFeeVnd',plan.source_fee_vnd::text));
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE'THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;
-- Actual canonical financial close, preserving its existing role and totals.
CREATE FUNCTION online_tournament_private.assert_published_result_v1(p_tournament_id uuid,p_revision bigint)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE r online_tournament_private.results_v1%ROWTYPE;
BEGIN
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id AND revision=p_revision;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 rt JOIN public.tournaments t ON t.id=rt.tournament_id
    WHERE rt.tournament_id=p_tournament_id AND rt.phase='complete'AND rt.runtime_epoch=r.runtime_epoch_after
      AND t.live_status='finished')THEN RAISE EXCEPTION 'tournament_result_not_published' USING ERRCODE='55000';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(r.ranked_entries)rank
    LEFT JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid
    LEFT JOIN public.tournament_seats physical ON physical.id=e.seat_id
    LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=e.id
    LEFT JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
    WHERE e.id IS NULL OR physical.id IS NULL OR ps.id IS NULL OR reg.status IS DISTINCT FROM 'confirmed'
      OR e.player_id IS DISTINCT FROM(rank->>'playerId')::uuid OR e.finished_place IS DISTINCT FROM(rank->>'position')::int
      OR e.current_stack IS DISTINCT FROM(rank->>'finalStack')::bigint OR physical.chip_count IS DISTINCT FROM e.current_stack
      OR ps.stack IS DISTINCT FROM e.current_stack OR ps.user_id IS DISTINCT FROM e.player_id OR physical.is_active IS DISTINCT FROM false
      OR e.status IS DISTINCT FROM CASE WHEN e.current_stack>0 THEN 'finished'ELSE 'busted'END
      OR physical.status IS DISTINCT FROM CASE WHEN e.current_stack>0 THEN 'finished'ELSE 'busted'END)
    OR EXISTS(SELECT 1 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
      WHERE t.tournament_id=p_tournament_id AND(t.status<>'closed'OR s.closed_at IS NULL))
    OR EXISTS(SELECT 1 FROM public.online_poker_tables t JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=t.id
      WHERE b.tournament_id=p_tournament_id AND t.status<>'closed')
    OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id
      WHERE b.tournament_id=p_tournament_id AND h.status<>'complete')THEN
    RAISE EXCEPTION 'tournament_result_published_drift' USING ERRCODE='23514';END IF;
END $$;
CREATE FUNCTION online_tournament_private.result_report_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path='' AS $$
  SELECT jsonb_build_object('reportId',r.id,'closedBy',r.closed_by,'closedAt',r.closed_at,'entryCount',r.entry_count,
    'buyInVnd',r.buy_in_total::text,'cashInVnd',r.cash_in_total::text,'clubRevenueVnd',r.club_revenue::text,
    'cashPrizeVnd',r.prize_total::text,'cashierBalanceVnd',r.cashier_balance::text,'reconcileDeltaVnd',r.reconcile_delta::text,
    'reconciled',r.reconciled,'detail',r.detail)
  FROM public.tournament_close_report r WHERE r.tournament_id=p_tournament_id;
$$;
CREATE FUNCTION public.op_tournament_close_result_v1(p_tournament_id uuid,p_result_revision bigint,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();r online_tournament_private.results_v1%ROWTYPE;
  prior online_tournament_private.result_requests_v1%ROWTYPE;intent jsonb;closed jsonb;report jsonb;proof jsonb;
BEGIN
  PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);
  IF p_request_id IS NULL OR p_result_revision IS NULL OR p_reason IS NULL OR length(btrim(p_reason))NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'tournament_result_close_invalid' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'resultRevision',p_result_revision::text,'reason',btrim(p_reason));
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'close'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  PERFORM online_tournament_private.assert_published_result_v1(p_tournament_id,p_result_revision);
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id;
  INSERT INTO online_tournament_private.result_contexts_v1(transaction_id,backend_pid,tournament_id,case_id,actor_id,operation,result_revision)
    VALUES(txid_current(),pg_backend_pid(),p_tournament_id,r.case_id,actor,'close',r.revision);
  closed:=public.close_tournament(p_tournament_id,btrim(p_reason));
  IF(closed->>'ok')IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'tournament_result_close_failed: %',closed USING ERRCODE='55000';END IF;
  report:=online_tournament_private.result_report_v1(p_tournament_id);
  IF report->'detail'->'onlineTournamentResult'->>'resultId'IS DISTINCT FROM r.result_id::text
    OR report->'detail'->'onlineTournamentResult'->>'revision'IS DISTINCT FROM r.revision::text THEN
    RAISE EXCEPTION 'tournament_result_close_report_conflict' USING ERRCODE='23514';END IF;
  DELETE FROM online_tournament_private.result_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
  proof:=jsonb_build_object('version',1,'status','financially_closed','tournamentId',p_tournament_id,'resultId',r.result_id,
    'resultRevision',r.revision::text,'canonicalOutcome',closed->>'outcome','report',report,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'close',intent,proof);
  PERFORM online_tournament_private.assert_result_close_actor_v1(actor,p_tournament_id);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_published_result_v1(uuid,bigint),
  online_tournament_private.result_report_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_close_result_v1(uuid,bigint,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_close_result_v1(uuid,bigint,text,uuid)TO authenticated;
-- Existing canonical ticket issuance must agree with the frozen TD result.
CREATE TABLE online_tournament_private.result_issues_v1(
  tournament_id uuid PRIMARY KEY REFERENCES public.satellite_award_issues(source_tournament_id),
  result_id uuid NOT NULL REFERENCES online_tournament_private.results_v1(result_id),
  result_revision bigint NOT NULL,linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(tournament_id,result_revision)REFERENCES online_tournament_private.results_v1(tournament_id,revision)
);
ALTER TABLE online_tournament_private.result_issues_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.result_issues_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER result_issue_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.result_issues_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE FUNCTION online_tournament_private.guard_result_issue_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r online_tournament_private.results_v1%ROWTYPE;club uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=NEW.source_tournament_id)THEN RETURN NEW;END IF;
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=NEW.source_tournament_id;
  IF NOT FOUND OR NEW.locked_results IS DISTINCT FROM r.awards OR NOT EXISTS(
    SELECT 1 FROM public.tournament_close_report report WHERE report.tournament_id=NEW.source_tournament_id
      AND report.detail->'onlineTournamentResult'->>'resultId'=r.result_id::text
      AND report.detail->'onlineTournamentResult'->>'revision'=r.revision::text)THEN
    RAISE EXCEPTION 'tournament_result_issue_mismatch' USING ERRCODE='23514';END IF;
  SELECT club_id INTO club FROM online_tournament_private.runtimes_v1 WHERE tournament_id=NEW.source_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(auth.uid(),NEW.source_tournament_id,club);
  PERFORM online_tournament_private.assert_published_result_v1(NEW.source_tournament_id,r.revision);
  RETURN NEW;
END $$;
CREATE FUNCTION online_tournament_private.link_result_issue_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=NEW.source_tournament_id)THEN
    INSERT INTO online_tournament_private.result_issues_v1(tournament_id,result_id,result_revision)
      SELECT tournament_id,result_id,revision FROM online_tournament_private.results_v1 WHERE tournament_id=NEW.source_tournament_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER aaa_online_tournament_issue_result_v1 BEFORE INSERT ON public.satellite_award_issues
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_result_issue_v1();
CREATE TRIGGER online_tournament_issue_result_link_v1 AFTER INSERT ON public.satellite_award_issues
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.link_result_issue_v1();
CREATE FUNCTION public.op_tournament_issue_result_v1(p_tournament_id uuid,p_result_revision bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;target uuid;parent uuid;r online_tournament_private.results_v1%ROWTYPE;
  prior online_tournament_private.result_requests_v1%ROWTYPE;intent jsonb;issuance jsonb;proof jsonb;already boolean;
BEGIN
  SELECT club_id INTO club FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  IF p_request_id IS NULL OR p_result_revision IS NULL THEN RAISE EXCEPTION 'tournament_result_issue_invalid' USING ERRCODE='22023';END IF;
  SELECT target_tournament_id INTO target FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id;
  FOR parent IN SELECT id FROM public.tournaments WHERE id IN(p_tournament_id,target)ORDER BY id LOOP
    PERFORM 1 FROM public.tournaments WHERE id=parent FOR UPDATE;
  END LOOP;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'resultRevision',p_result_revision::text);
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'issue'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    issuance:=public.satellite_get_issuance_v1(p_tournament_id);
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
    RETURN prior.receipt||jsonb_build_object('issuance',issuance,'replayed',true);
  END IF;
  PERFORM online_tournament_private.assert_published_result_v1(p_tournament_id,p_result_revision);
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id;
  already:=EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id);
  IF already THEN
    IF NOT EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id AND locked_results=r.awards)
      OR NOT EXISTS(SELECT 1 FROM online_tournament_private.result_issues_v1
        WHERE tournament_id=p_tournament_id AND result_id=r.result_id AND result_revision=r.revision)THEN
      RAISE EXCEPTION 'tournament_result_issue_conflict' USING ERRCODE='23514';END IF;
  ELSE
    PERFORM public.satellite_issue_tickets_v2(p_tournament_id,r.awards,p_request_id);
  END IF;
  issuance:=public.satellite_get_issuance_v1(p_tournament_id);
  IF(issuance->>'issued')IS DISTINCT FROM 'true'OR issuance->'results'IS DISTINCT FROM r.awards THEN
    RAISE EXCEPTION 'tournament_result_issue_unavailable' USING ERRCODE='55000';END IF;
  proof:=jsonb_build_object('version',1,'status','tickets_issued','tournamentId',p_tournament_id,'resultId',r.result_id,
    'resultRevision',r.revision::text,'issuance',issuance,'alreadyIssued',already,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'issue',intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.guard_result_issue_v1(),online_tournament_private.link_result_issue_v1()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_issue_result_v1(uuid,bigint,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_issue_result_v1(uuid,bigint,uuid)TO authenticated;
-- Current Cashier scope, effective redemption and audited initial projection.
CREATE FUNCTION online_tournament_private.assert_ticket_actor_v1(p_actor uuid,p_ticket_id uuid,p_expected_club uuid,p_owner_only boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE club uuid;
BEGIN
  SELECT club_id INTO club FROM public.satellite_tickets WHERE id=p_ticket_id;
  IF club IS NULL OR(p_expected_club IS NOT NULL AND club IS DISTINCT FROM p_expected_club)THEN
    RAISE EXCEPTION 'satellite_ticket_club_mismatch' USING ERRCODE='42501';END IF;
  IF p_actor IS NULL OR NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club AND c.owner_id=p_actor)
    OR(NOT p_owner_only AND public.is_club_cashier(p_actor,club)))THEN
    RAISE EXCEPTION 'satellite_ticket_actor_not_allowed' USING ERRCODE='42501';END IF;
END $$;
CREATE FUNCTION online_tournament_private.effective_redemption_v1(p_ticket_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path='' AS $$
  SELECT req.response||jsonb_build_object('effectiveRequestId',req.request_id,'redeemedBy',req.actor_id,
    'status',CASE WHEN reversal.request_id IS NULL THEN 'redeemed'ELSE 'reversed'END,'reversalRequestId',reversal.request_id)
  FROM public.satellite_redemption_requests req LEFT JOIN public.satellite_redemption_reversals reversal ON reversal.ticket_id=req.ticket_id
  WHERE req.ticket_id=p_ticket_id;
$$;
CREATE FUNCTION public.satellite_verify_ticket_v2(p_club_id uuid,p_code uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();ticket uuid;proof jsonb;
BEGIN
  IF p_club_id IS NULL OR p_code IS NULL THEN RAISE EXCEPTION 'satellite_verify_request_invalid' USING ERRCODE='22023';END IF;
  SELECT id INTO ticket FROM public.satellite_tickets WHERE redemption_code=p_code;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,ticket,p_club_id,false);
  proof:=public.satellite_verify_ticket_v1(p_code)||jsonb_build_object('clubId',p_club_id,
    'effectiveReceipt',online_tournament_private.effective_redemption_v1(ticket));
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,ticket,p_club_id,false);
  RETURN proof;
END $$;
CREATE FUNCTION public.satellite_get_redemption_receipt_v2(p_club_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();req public.satellite_redemption_requests%ROWTYPE;proof jsonb;
BEGIN
  IF p_club_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'satellite_receipt_request_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO req FROM public.satellite_redemption_requests WHERE request_id=p_request_id AND actor_id=actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'satellite_receipt_not_found' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,req.ticket_id,p_club_id,false);
  proof:=online_tournament_private.effective_redemption_v1(req.ticket_id)||jsonb_build_object('clubId',p_club_id,'idempotent',true);
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,req.ticket_id,p_club_id,false);
  RETURN proof;
END $$;
CREATE FUNCTION public.satellite_redeem_ticket_v2(p_club_id uuid,p_current_code uuid,p_request_id uuid,
  p_redeemed_for_player_id uuid,p_source_entry_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();ticket public.satellite_tickets%ROWTYPE;prior public.satellite_redemption_requests%ROWTYPE;
  proof jsonb;canonical jsonb;source_entry uuid;
BEGIN
  IF p_club_id IS NULL OR p_current_code IS NULL OR p_request_id IS NULL OR p_redeemed_for_player_id IS NULL THEN
    RAISE EXCEPTION 'satellite_redeem_request_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO prior FROM public.satellite_redemption_requests WHERE request_id=p_request_id;
  IF FOUND AND prior.actor_id=actor THEN
    SELECT * INTO ticket FROM public.satellite_tickets WHERE id=prior.ticket_id;
  ELSE SELECT * INTO ticket FROM public.satellite_tickets WHERE redemption_code=p_current_code;END IF;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,ticket.id,p_club_id,false);
  -- Match canonical redemption's parent serialization before interpreting a
  -- competing Cashier's committed effect. Re-read after the actual row wait.
  PERFORM 1 FROM public.tournaments WHERE id=ticket.target_tournament_id FOR UPDATE;
  SELECT * INTO ticket FROM public.satellite_tickets WHERE id=ticket.id;
  SELECT * INTO prior FROM public.satellite_redemption_requests WHERE request_id=p_request_id;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,ticket.id,p_club_id,false);
  IF prior.request_id IS NOT NULL AND prior.actor_id IS DISTINCT FROM actor THEN
    RAISE EXCEPTION 'satellite_redeem_request_conflict' USING ERRCODE='23505';END IF;
  IF prior.request_id IS NULL AND ticket.redemption_code IS DISTINCT FROM p_current_code THEN
    RAISE EXCEPTION 'satellite_ticket_not_current' USING ERRCODE='22023';END IF;
  IF prior.request_id IS NULL AND ticket.status='redeemed'THEN
    SELECT reg.source_entry_id INTO source_entry FROM public.tournament_registrations reg WHERE reg.id=ticket.registration_id;
    IF ticket.redeemed_for_player_id IS DISTINCT FROM p_redeemed_for_player_id OR source_entry IS DISTINCT FROM p_source_entry_id THEN
      RAISE EXCEPTION 'satellite_redeem_effective_intent_conflict' USING ERRCODE='23505';END IF;
    proof:=online_tournament_private.effective_redemption_v1(ticket.id);
    IF proof IS NULL THEN RAISE EXCEPTION 'satellite_redeem_receipt_unavailable' USING ERRCODE='55000';END IF;
    proof:=proof||jsonb_build_object('clubId',p_club_id,'alreadyEffective',true,'idempotent',true);
  ELSE
    canonical:=public.satellite_redeem_ticket_v1(p_current_code,p_request_id,p_redeemed_for_player_id,p_source_entry_id);
    proof:=online_tournament_private.effective_redemption_v1(ticket.id);
    IF proof IS NULL THEN RAISE EXCEPTION 'satellite_redeem_receipt_unavailable' USING ERRCODE='55000';END IF;
    proof:=proof||jsonb_build_object('clubId',p_club_id,'alreadyEffective',false,'idempotent',coalesce((canonical->>'idempotent')::boolean,false));
  END IF;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,ticket.id,p_club_id,false);
  RETURN proof;
END $$;
CREATE TABLE online_tournament_private.reversal_projection_archives_v1(
  reversal_request_id uuid PRIMARY KEY REFERENCES public.satellite_redemption_reversals(request_id),
  entry_id uuid NOT NULL REFERENCES public.tournament_entries(id),projection jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE online_tournament_private.reversal_projection_archives_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.reversal_projection_archives_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER reversal_projection_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.reversal_projection_archives_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE FUNCTION online_tournament_private.guard_redemption_reversal_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE projection public.tournament_chip_counts%ROWTYPE;entry public.tournament_entries%ROWTYPE;tour public.tournaments%ROWTYPE;
BEGIN
  PERFORM online_tournament_private.assert_ticket_actor_v1(NEW.actor_id,NEW.ticket_id,NULL,true);
  IF EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 WHERE entry_id=NEW.entry_id)THEN
    RAISE EXCEPTION 'satellite_reversal_after_floor_arrival' USING ERRCODE='23514';END IF;
  SELECT * INTO entry FROM public.tournament_entries WHERE id=NEW.entry_id;
  SELECT * INTO tour FROM public.tournaments WHERE id=entry.tournament_id;
  SELECT * INTO projection FROM public.tournament_chip_counts c
    WHERE c.tournament_id=entry.tournament_id AND c.player_id=entry.player_id AND c.entry_number=entry.entry_no FOR UPDATE;
  IF FOUND AND(NOT EXISTS(SELECT 1 FROM online_tournament_private.result_issues_v1 WHERE tournament_id=NEW.source_tournament_id)
    OR projection.chip_count IS DISTINCT FROM tour.starting_stack OR projection.updated_at IS DISTINCT FROM entry.seated_at)THEN
    RAISE EXCEPTION 'satellite_reversal_unsafe_projection' USING ERRCODE='23514';END IF;
  PERFORM online_tournament_private.assert_ticket_actor_v1(NEW.actor_id,NEW.ticket_id,NULL,true);
  RETURN NEW;
END $$;
CREATE FUNCTION online_tournament_private.archive_reversal_projection_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE entry public.tournament_entries%ROWTYPE;projection public.tournament_chip_counts%ROWTYPE;
BEGIN
  IF EXISTS(SELECT 1 FROM online_tournament_private.result_issues_v1 WHERE tournament_id=NEW.source_tournament_id)THEN
    SELECT * INTO entry FROM public.tournament_entries WHERE id=NEW.entry_id;
    SELECT * INTO projection FROM public.tournament_chip_counts c
      WHERE c.tournament_id=entry.tournament_id AND c.player_id=entry.player_id AND c.entry_number=entry.entry_no;
    IF FOUND THEN
      INSERT INTO online_tournament_private.reversal_projection_archives_v1 VALUES(NEW.request_id,NEW.entry_id,to_jsonb(projection),clock_timestamp());
      DELETE FROM public.tournament_chip_counts WHERE id=projection.id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER aaa_online_redemption_reversal_played_v1 BEFORE INSERT ON public.satellite_redemption_reversals
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_redemption_reversal_v1();
CREATE TRIGGER online_redemption_reversal_projection_v1 AFTER INSERT ON public.satellite_redemption_reversals
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.archive_reversal_projection_v1();
REVOKE ALL ON FUNCTION online_tournament_private.assert_ticket_actor_v1(uuid,uuid,uuid,boolean),
  online_tournament_private.effective_redemption_v1(uuid),online_tournament_private.guard_redemption_reversal_v1(),
  online_tournament_private.archive_reversal_projection_v1()FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.satellite_verify_ticket_v2(uuid,uuid),public.satellite_get_redemption_receipt_v2(uuid,uuid),
  public.satellite_redeem_ticket_v2(uuid,uuid,uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.satellite_verify_ticket_v2(uuid,uuid),public.satellite_get_redemption_receipt_v2(uuid,uuid),
  public.satellite_redeem_ticket_v2(uuid,uuid,uuid,uuid,uuid)TO authenticated;

-- Pinned canonical receipt authority and unplayed-reversal compatibility.
DO $$ BEGIN IF md5(pg_get_functiondef('public.satellite_redeem_ticket_v1(uuid,uuid,uuid,uuid)'::regprocedure))IS DISTINCT FROM '56a73fcb69fcb548aa9002157c5d6527'THEN RAISE EXCEPTION 'satellite_receipt_contract_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.satellite_redeem_ticket_v1(p_current_code uuid, p_request_id uuid, p_redeemed_for_player_id uuid, p_source_entry_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_hash text;
  v_prior public.satellite_redemption_requests%ROWTYPE;
  v_ticket public.satellite_tickets%ROWTYPE;
  v_tour public.tournaments%ROWTYPE;
  v_latest public.tournament_entries%ROWTYPE;
  v_reg_id uuid;
  v_ref text;
  v_result jsonb;
  v_role text;
  v_attempt integer;
BEGIN
  IF v_actor IS NULL OR p_current_code IS NULL OR p_request_id IS NULL
     OR p_redeemed_for_player_id IS NULL THEN
    RAISE EXCEPTION 'satellite_redeem_request_invalid' USING ERRCODE='22023';
  END IF;
  v_hash:=pg_catalog.md5(pg_catalog.jsonb_build_object(
    'code',p_current_code,'sourceEntry',p_source_entry_id,
    'player',p_redeemed_for_player_id)::text);
  SELECT * INTO v_prior FROM public.satellite_redemption_requests
    WHERE request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.actor_id IS DISTINCT FROM v_actor
       OR v_prior.redeemed_for_player_id IS DISTINCT FROM p_redeemed_for_player_id
       OR v_prior.request_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'satellite_redeem_request_conflict' USING ERRCODE='23505';
    END IF;
    PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,v_prior.ticket_id,NULL,false);
    RETURN v_prior.response || pg_catalog.jsonb_build_object('idempotent',true);
  END IF;
  SELECT * INTO v_ticket FROM public.satellite_tickets
    WHERE redemption_code=p_current_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'satellite_ticket_not_current' USING ERRCODE='22023';
  END IF;
  -- Common player+tournament serialization, even with no participation row.
  -- Cashier app registration and canonical offline buy-in also use this row.
  -- Do not take an existing registration lock: Cashier confirm is reg-first.
  SELECT * INTO v_tour FROM public.tournaments
    WHERE id=v_ticket.target_tournament_id FOR UPDATE;
  SELECT * INTO v_prior FROM public.satellite_redemption_requests
    WHERE request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.actor_id IS DISTINCT FROM v_actor
       OR v_prior.redeemed_for_player_id IS DISTINCT FROM p_redeemed_for_player_id
       OR v_prior.request_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'satellite_redeem_request_conflict' USING ERRCODE='23505';
    END IF;
    PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,v_prior.ticket_id,NULL,false);
    RETURN v_prior.response || pg_catalog.jsonb_build_object('idempotent',true);
  END IF;
  SELECT * INTO v_ticket FROM public.satellite_tickets
    WHERE id=v_ticket.id FOR UPDATE;
  IF v_ticket.status IS DISTINCT FROM 'issued'
     OR v_ticket.redemption_code IS DISTINCT FROM p_current_code
     OR v_tour.club_id IS DISTINCT FROM v_ticket.club_id
     OR v_tour.operations_mode IS DISTINCT FROM 'standard'
     OR v_tour.status::text NOT IN ('scheduled','live','active','registering')
     OR public.is_tournament_registration_closed(v_tour.id)
     OR v_ticket.target_buy_in_vnd IS NULL
     OR v_ticket.target_rake_vnd IS NULL
     OR v_ticket.target_service_fee_vnd IS NULL THEN
    RAISE EXCEPTION 'satellite_ticket_or_target_not_ready' USING ERRCODE='23514';
  END IF;
  IF NOT (public.is_club_cashier(v_actor,v_ticket.club_id)
    OR EXISTS (SELECT 1 FROM public.clubs c
               WHERE c.id=v_ticket.club_id AND c.owner_id=v_actor)) THEN
    RAISE EXCEPTION 'satellite_cashier_actor_not_allowed' USING ERRCODE='42501';
  END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(v_ticket.club_id);
  IF NOT public.cashier_tour_active_v1(v_ticket.club_id) THEN
    RAISE EXCEPTION 'satellite_cashier_not_active' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_seats s
             WHERE s.tournament_id=v_tour.id
               AND s.player_id=p_redeemed_for_player_id AND s.is_active) THEN
    RAISE EXCEPTION 'satellite_player_already_seated' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_latest FROM public.tournament_entries e
    WHERE e.tournament_id=v_tour.id AND e.player_id=p_redeemed_for_player_id
    ORDER BY e.entry_no DESC,e.id DESC LIMIT 1;
  IF p_source_entry_id IS NULL THEN
    IF v_latest.id IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.tournament_registrations r
      WHERE r.tournament_id=v_tour.id AND r.player_id=p_redeemed_for_player_id
        AND r.status IN ('pending','confirmed')) THEN
      RAISE EXCEPTION 'satellite_initial_entry_already_exists' USING ERRCODE='23514';
    END IF;
  ELSE
    IF v_latest.id IS DISTINCT FROM p_source_entry_id
       OR v_latest.status IS DISTINCT FROM 'busted'
       OR EXISTS (SELECT 1 FROM public.tournament_registrations r
          WHERE r.source_entry_id=p_source_entry_id AND r.status IN ('pending','confirmed'))
       OR v_tour.registration_closed_at IS NOT NULL
       OR (v_tour.current_level IS NOT NULL AND
           v_tour.current_level>coalesce(v_tour.late_reg_close_level,6)) THEN
      RAISE EXCEPTION 'satellite_reentry_not_eligible' USING ERRCODE='23514';
    END IF;
    IF pg_catalog.to_regprocedure('public.confirm_reentry_and_assign_seat(uuid,uuid,text)') IS NULL THEN
      RAISE EXCEPTION 'satellite_reentry_confirm_unavailable' USING ERRCODE='23514';
    END IF;
  END IF;
  -- Only this SECURITY DEFINER path may seed a server-priced voucher row.
  -- Restore the JWT role before confirmation and on every exception.
  v_role:=pg_catalog.current_setting('request.jwt.claim.role',true);
  PERFORM pg_catalog.set_config('request.jwt.claim.role','service_role',true);
  BEGIN
    FOR v_attempt IN 1..5 LOOP
      v_ref:='SATV-'||upper(pg_catalog.left(pg_catalog.replace(gen_random_uuid()::text,'-',''),12));
      BEGIN
        INSERT INTO public.tournament_registrations(
          tournament_id,player_id,club_id,buy_in,platform_fixed_fee,total_pay,
          reference_code,status,source_entry_id,price_snapshot)
        VALUES(v_tour.id,p_redeemed_for_player_id,v_ticket.club_id,
          v_ticket.target_buy_in_vnd,0,v_ticket.target_entry_price_vnd,
          v_ref,'pending',p_source_entry_id,
          pg_catalog.jsonb_build_object('buy_in',v_ticket.target_buy_in_vnd,
            'rake',v_ticket.target_rake_vnd,
            'service_fee',v_ticket.target_service_fee_vnd,'platform_fee',0,
            'waived_rake',0,'free_rake_applied',false,
            'total_pay',v_ticket.target_entry_price_vnd,
            'tender','satellite_ticket','ticket_id',v_ticket.id))
        RETURNING id INTO v_reg_id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF v_attempt=5 THEN RAISE; END IF;
      END;
    END LOOP;
    PERFORM pg_catalog.set_config('request.jwt.claim.role',coalesce(v_role,''),true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('request.jwt.claim.role',coalesce(v_role,''),true);
    RAISE;
  END;
  PERFORM pg_catalog.set_config('app.satellite_redeem_request_id',p_request_id::text,true);
  INSERT INTO public.satellite_ticket_value_transfers(
    ticket_id,source_tournament_id,target_tournament_id,registration_id,club_id,
    source_debit_vnd,target_credit_vnd,target_buy_in_vnd,target_rake_vnd,
    target_service_fee_vnd,actor_id,redeemed_for_player_id,request_id)
  VALUES(v_ticket.id,v_ticket.source_tournament_id,v_tour.id,v_reg_id,v_ticket.club_id,
    v_ticket.target_entry_price_vnd,v_ticket.target_entry_price_vnd,
    v_ticket.target_buy_in_vnd,v_ticket.target_rake_vnd,
    v_ticket.target_service_fee_vnd,v_actor,p_redeemed_for_player_id,p_request_id);
  UPDATE public.tournament_registrations SET cashier_paid_at=now() WHERE id=v_reg_id;
  IF p_source_entry_id IS NULL THEN
    v_result:=public.confirm_registration_and_assign_seat(v_reg_id,v_actor,'random_balanced');
  ELSE
    v_result:=public.confirm_reentry_and_assign_seat(v_reg_id,v_actor,'random_balanced');
  END IF;
  IF v_result->>'ok' IS DISTINCT FROM 'true'
     OR nullif(v_result->>'entry_id','') IS NULL
     OR nullif(v_result->>'receipt_id','') IS NULL THEN
    RAISE EXCEPTION 'satellite_seating_failed: %',coalesce(v_result->>'error','missing_receipt')
      USING ERRCODE='23514';
  END IF;
  UPDATE public.satellite_tickets SET status='redeemed',redeemed_at=now(),
    redeemed_by=v_actor,redeemed_for_player_id=p_redeemed_for_player_id,
    registration_id=v_reg_id WHERE id=v_ticket.id;
  v_result:=pg_catalog.jsonb_build_object('ok',true,'ticketId',v_ticket.id,
    'sourceTournamentId',v_ticket.source_tournament_id,
    'targetTournamentId',v_tour.id,'winnerPlayerId',v_ticket.winner_player_id,
    'redeemedForPlayerId',p_redeemed_for_player_id,'registrationId',v_reg_id,
    'entryId',v_result->>'entry_id','seatId',v_result->>'seat_id',
    'receiptId',v_result->>'receipt_id','receiptCode',v_result->>'receipt_code',
    'sourceDebitVnd',v_ticket.target_entry_price_vnd::text,
    'targetCreditVnd',v_ticket.target_entry_price_vnd::text,
    'buyInVnd',v_ticket.target_buy_in_vnd::text,
    'feeVnd',v_ticket.target_fee_vnd::text,'idempotent',false);
  INSERT INTO public.satellite_redemption_requests(
    request_id,actor_id,redeemed_for_player_id,request_hash,ticket_id,response)
  VALUES(p_request_id,v_actor,p_redeemed_for_player_id,v_hash,v_ticket.id,v_result);
  PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,v_ticket.id,NULL,false);
  RETURN v_result;
END $function$;

DO $$ BEGIN IF md5(pg_get_functiondef('public.satellite_get_redemption_receipt_v1(uuid)'::regprocedure))IS DISTINCT FROM '7c5987629371cba847c971262a26fa2e'THEN RAISE EXCEPTION 'satellite_receipt_contract_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.satellite_get_redemption_receipt_v1(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_request public.satellite_redemption_requests%ROWTYPE;
        v_reversal public.satellite_redemption_reversals%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'satellite_receipt_request_invalid' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_request FROM public.satellite_redemption_requests
    WHERE request_id=p_request_id;
  IF NOT FOUND OR v_request.actor_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'satellite_receipt_not_found' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_reversal FROM public.satellite_redemption_reversals
    WHERE ticket_id=v_request.ticket_id;
  PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,v_request.ticket_id,NULL,false);
  RETURN v_request.response || pg_catalog.jsonb_build_object(
    'status',CASE WHEN v_reversal.request_id IS NULL THEN 'redeemed'
                  ELSE 'reversed' END,
    'reversalRequestId',v_reversal.request_id);
END $function$;

DO $$ BEGIN IF md5(pg_get_functiondef('public.satellite_approve_redemption_reversal_v1(uuid,uuid,text,uuid)'::regprocedure))IS DISTINCT FROM 'b665e5e9a0cd66be870bec28f599c62d'THEN RAISE EXCEPTION 'satellite_receipt_contract_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.satellite_approve_redemption_reversal_v1(p_ticket_id uuid, p_correction_request_id uuid, p_approved_reason text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();
        v_prior public.satellite_redemption_reversals%ROWTYPE;
        v_ticket public.satellite_tickets%ROWTYPE;
        v_transfer public.satellite_ticket_value_transfers%ROWTYPE;
        v_reg public.tournament_registrations%ROWTYPE;
        v_entry public.tournament_entries%ROWTYPE;
        v_seat public.tournament_seats%ROWTYPE;
        v_receipt public.seat_draw_receipts%ROWTYPE;
        v_correction public.satellite_redemption_correction_requests%ROWTYPE;
        v_tour public.tournaments%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR p_ticket_id IS NULL OR p_correction_request_id IS NULL
     OR p_request_id IS NULL
     OR length(pg_catalog.btrim(coalesce(p_approved_reason,''))) NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'satellite_reversal_request_invalid' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_ticket FROM public.satellite_tickets WHERE id=p_ticket_id;
  IF NOT FOUND OR v_ticket.status IS DISTINCT FROM 'redeemed' THEN
    RAISE EXCEPTION 'satellite_reversal_ticket_not_redeemed' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clubs c
    WHERE c.id=v_ticket.club_id AND c.owner_id=v_actor) THEN
    RAISE EXCEPTION 'satellite_reversal_owner_required' USING ERRCODE='42501';
  END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(v_ticket.club_id);
  SELECT * INTO v_prior FROM public.satellite_redemption_reversals
    WHERE request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.actor_id IS DISTINCT FROM v_actor
       OR v_prior.ticket_id IS DISTINCT FROM p_ticket_id
       OR v_prior.correction_request_id IS DISTINCT FROM p_correction_request_id
       OR v_prior.approved_reason IS DISTINCT FROM pg_catalog.btrim(p_approved_reason) THEN
      RAISE EXCEPTION 'satellite_reversal_request_conflict' USING ERRCODE='23505';
    END IF;
    PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,p_ticket_id,NULL,true);
    RETURN pg_catalog.jsonb_build_object('ok',true,'status','reversed',
      'ticketId',p_ticket_id,'requestId',p_request_id,'idempotent',true);
  END IF;
  -- Match Cashier reg-first lock order. The tournament row then fences hand
  -- inserts, direct registration creation and voucher seat/receipt changes.
  SELECT * INTO v_reg FROM public.tournament_registrations
    WHERE id=v_ticket.registration_id FOR UPDATE;
  SELECT * INTO v_tour FROM public.tournaments
    WHERE id=v_ticket.target_tournament_id FOR UPDATE;
  SELECT * INTO v_ticket FROM public.satellite_tickets
    WHERE id=p_ticket_id FOR UPDATE;
  SELECT * INTO v_prior FROM public.satellite_redemption_reversals
    WHERE ticket_id=p_ticket_id;
  IF FOUND THEN
    RAISE EXCEPTION 'satellite_ticket_already_reversed' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_transfer FROM public.satellite_ticket_value_transfers
    WHERE ticket_id=p_ticket_id;
  SELECT * INTO v_correction FROM public.satellite_redemption_correction_requests
    WHERE request_id=p_correction_request_id;
  IF v_reg.id IS NULL OR v_tour.id IS NULL OR v_transfer.id IS NULL
     OR v_correction.request_id IS NULL
     OR v_correction.ticket_id IS DISTINCT FROM p_ticket_id
     OR v_correction.transfer_id IS DISTINCT FROM v_transfer.id
     OR v_ticket.status IS DISTINCT FROM 'redeemed'
     OR v_reg.id IS DISTINCT FROM v_transfer.registration_id
     OR v_reg.status IS DISTINCT FROM 'confirmed'
     OR v_reg.club_id IS DISTINCT FROM v_ticket.club_id
     OR v_reg.player_id IS DISTINCT FROM v_ticket.redeemed_for_player_id
     OR v_tour.id IS DISTINCT FROM v_reg.tournament_id
     OR v_tour.status::text NOT IN ('scheduled','registering','live','active') THEN
    RAISE EXCEPTION 'satellite_reversal_evidence_not_ready' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_entry FROM public.tournament_entries
    WHERE registration_id=v_reg.id FOR UPDATE;
  SELECT * INTO v_seat FROM public.tournament_seats
    WHERE entry_id=v_entry.id FOR UPDATE;
  SELECT * INTO v_receipt FROM public.seat_draw_receipts
    WHERE registration_id=v_reg.id AND entry_id=v_entry.id FOR UPDATE;
  IF v_entry.id IS NULL OR v_seat.id IS NULL OR v_receipt.id IS NULL
     OR v_entry.status IS DISTINCT FROM 'seated'
     OR v_entry.player_id IS DISTINCT FROM v_reg.player_id
     OR v_entry.current_stack IS DISTINCT FROM v_tour.starting_stack
     OR v_seat.player_id IS DISTINCT FROM v_reg.player_id
     OR v_seat.is_active IS DISTINCT FROM true
     OR v_seat.status IS DISTINCT FROM 'active'
     OR v_seat.chip_count IS DISTINCT FROM v_tour.starting_stack
     OR v_receipt.status NOT IN ('issued','printed')
     OR v_receipt.seat_id IS DISTINCT FROM v_seat.id
     OR (SELECT count(*) FROM public.tournament_entries e
         WHERE e.registration_id=v_reg.id)<>1
     OR (SELECT count(*) FROM public.tournament_seats s
         WHERE s.entry_id=v_entry.id)<>1
     OR (SELECT count(*) FROM public.seat_draw_receipts r
         WHERE r.registration_id=v_reg.id)<>1
     OR EXISTS (SELECT 1 FROM public.tournament_hands h
         WHERE h.tournament_id=v_tour.id)
     OR EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=v_entry.id)
     OR EXISTS (SELECT 1 FROM public.tournament_chip_counts c
         WHERE c.tournament_id=v_tour.id AND c.player_id=v_reg.player_id AND c.entry_number=v_entry.entry_no
           AND(c.chip_count IS DISTINCT FROM v_tour.starting_stack OR c.updated_at IS DISTINCT FROM v_entry.seated_at
             OR NOT EXISTS(SELECT 1 FROM online_tournament_private.result_issues_v1 WHERE tournament_id=v_ticket.source_tournament_id)))
     OR (SELECT count(*) FROM public.seat_assignment_history h
         WHERE h.entry_id=v_entry.id)<>1 THEN
    RAISE EXCEPTION 'satellite_reversal_unsafe_after_play_or_move' USING ERRCODE='23514';
  END IF;
  PERFORM pg_catalog.set_config('app.satellite_reversal_request_id',p_request_id::text,true);
  INSERT INTO public.satellite_redemption_reversals(
    request_id,correction_request_id,ticket_id,original_transfer_id,
    source_tournament_id,target_tournament_id,registration_id,entry_id,
    seat_id,receipt_id,club_id,target_debit_vnd,source_credit_vnd,
    actor_id,approved_reason)
  VALUES(p_request_id,p_correction_request_id,p_ticket_id,v_transfer.id,
    v_transfer.source_tournament_id,v_transfer.target_tournament_id,v_reg.id,
    v_entry.id,v_seat.id,v_receipt.id,v_ticket.club_id,
    v_transfer.target_credit_vnd,v_transfer.source_debit_vnd,
    v_actor,pg_catalog.btrim(p_approved_reason));
  UPDATE public.seat_draw_receipts SET status='cancelled',cancelled_at=now()
    WHERE id=v_receipt.id;
  UPDATE public.tournament_seats SET status='cancelled',is_active=false
    WHERE id=v_seat.id;
  UPDATE public.tournament_entries SET status='cancelled' WHERE id=v_entry.id;
  UPDATE public.tournament_registrations SET status='cancelled',cancelled_at=now(),
    cancelled_by=v_actor,cancellation_reason='Satellite redemption reversal '
      ||p_request_id::text WHERE id=v_reg.id;
  PERFORM online_tournament_private.assert_ticket_actor_v1(v_actor,p_ticket_id,NULL,true);
  RETURN pg_catalog.jsonb_build_object('ok',true,'status','reversed',
    'ticketId',p_ticket_id,'requestId',p_request_id,
    'correctionRequestId',p_correction_request_id,'registrationId',v_reg.id,
    'entryId',v_entry.id,'seatId',v_seat.id,'receiptId',v_receipt.id,
    'targetDebitVnd',v_transfer.target_credit_vnd::text,
    'sourceCreditVnd',v_transfer.source_debit_vnd::text,'idempotent',false);
END $function$;
-- Effective ticket status after audited reversal.
DO $$ BEGIN IF md5(pg_get_functiondef('public.satellite_get_issuance_v1(uuid)'::regprocedure))IS DISTINCT FROM '99b9f56ad26f85be6b37cef4873abbbb'THEN RAISE EXCEPTION 'satellite_issuance_view_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.satellite_get_issuance_v1(p_source_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_issue public.satellite_award_issues%ROWTYPE;
        v_tickets jsonb;
BEGIN
  IF v_actor IS NULL OR p_source_tournament_id IS NULL THEN
    RAISE EXCEPTION 'satellite_auth_required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_issue FROM public.satellite_award_issues
    WHERE source_tournament_id=p_source_tournament_id;
  IF NOT FOUND THEN
    PERFORM public.satellite_get_award_plan_v1(p_source_tournament_id);
    RETURN pg_catalog.jsonb_build_object('ok',true,'issued',false);
  END IF;
  IF NOT (EXISTS(SELECT 1 FROM public.clubs c
      WHERE c.id=v_issue.club_id AND c.owner_id=v_actor)
      OR public.is_club_floor(v_actor,v_issue.club_id)
      OR public.has_role(v_actor,'super_admin'::public.app_role)) THEN
    RAISE EXCEPTION 'satellite_actor_not_allowed' USING ERRCODE='42501';
  END IF;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',t.id,'serial',t.serial_no,
    'code',CASE WHEN t.status='issued'AND NOT EXISTS(SELECT 1 FROM public.satellite_redemption_reversals reversal WHERE reversal.ticket_id=t.id)THEN t.redemption_code ELSE NULL END,
    'position',t.award_position,'winnerPlayerId',t.winner_player_id,
    'targetTournamentId',t.target_tournament_id,
    'targetEntryPriceVnd',t.target_entry_price_vnd::text,'status',CASE WHEN EXISTS(SELECT 1 FROM public.satellite_redemption_reversals reversal WHERE reversal.ticket_id=t.id)THEN 'reversed'ELSE t.status END)
    ORDER BY t.serial_no),'[]'::jsonb) INTO v_tickets
    FROM public.satellite_tickets t
    WHERE t.source_tournament_id=p_source_tournament_id;
  RETURN pg_catalog.jsonb_build_object('ok',true,'issued',true,
    'ticketTotal',v_issue.ticket_total,
    'cashTotalVnd',v_issue.cash_total_vnd::text,
    'results',v_issue.locked_results,'tickets',v_tickets,
    'issuedAt',v_issue.issued_at);
END $function$;

-- TD correction proposal and explicit financial handoff.
CREATE FUNCTION online_tournament_private.normalize_result_ranks_v1(p_tournament_id uuid,p_ranked_entries jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE entry_count int;ranks jsonb;
BEGIN
  IF jsonb_typeof(p_ranked_entries)IS DISTINCT FROM 'array'OR pg_column_size(p_ranked_entries)>1048576 THEN
    RAISE EXCEPTION 'tournament_result_ranks_invalid' USING ERRCODE='22023';END IF;
  SELECT count(*)INTO entry_count FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id;
  IF jsonb_array_length(p_ranked_entries)<>entry_count OR entry_count<2
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_ranked_entries)s WHERE jsonb_typeof(s)<>'object'
      OR(SELECT count(*)FROM jsonb_object_keys(s))<>2 OR NOT(s?&ARRAY['entryId','position'])
      OR jsonb_typeof(s->'position')IS DISTINCT FROM 'number'OR coalesce(s->>'position','')!~'^[1-9][0-9]{0,8}$'
      OR coalesce(s->>'entryId','')!~'^[0-9a-fA-F-]{36}$')THEN
    RAISE EXCEPTION 'tournament_result_ranks_invalid' USING ERRCODE='22023';END IF;
  IF(SELECT count(DISTINCT(s->>'entryId')::uuid)FROM jsonb_array_elements(p_ranked_entries)s)<>entry_count
    OR(SELECT count(DISTINCT(s->>'position')::int)FROM jsonb_array_elements(p_ranked_entries)s)<>entry_count
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_ranked_entries)s
      WHERE(s->>'position')::int>entry_count OR NOT EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 e
        WHERE e.tournament_id=p_tournament_id AND e.entry_id=(s->>'entryId')::uuid))THEN
    RAISE EXCEPTION 'tournament_result_ranks_invalid' USING ERRCODE='22023';END IF;
  SELECT jsonb_agg(jsonb_build_object('entryId',(s->>'entryId')::uuid,'position',(s->>'position')::int)
    ORDER BY(s->>'position')::int)INTO ranks FROM jsonb_array_elements(p_ranked_entries)s;
  RETURN ranks;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.normalize_result_ranks_v1(uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE online_tournament_private.result_corrections_v1(
  correction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.results_v1(tournament_id),
  result_id uuid NOT NULL REFERENCES online_tournament_private.results_v1(result_id),base_revision bigint NOT NULL,
  proposed_ranks jsonb NOT NULL,proposed_awards jsonb NOT NULL,affected_tickets jsonb NOT NULL,
  status text NOT NULL CHECK(status IN('td_review','ticket_review','held_after_received_seat')),
  reason text NOT NULL CHECK(length(btrim(reason))BETWEEN 8 AND 500),proposal_digest text NOT NULL,
  requested_by uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tournament_id,proposal_digest)
);
CREATE TABLE online_tournament_private.result_correction_finance_v1(
  correction_id uuid NOT NULL REFERENCES online_tournament_private.result_corrections_v1(correction_id),
  ticket_id uuid NOT NULL REFERENCES public.satellite_tickets(id),
  financial_request_id uuid NOT NULL REFERENCES public.satellite_redemption_correction_requests(request_id),
  linked_by uuid NOT NULL REFERENCES auth.users(id),reason text NOT NULL,linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(correction_id,ticket_id)
);
ALTER TABLE online_tournament_private.result_corrections_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.result_correction_finance_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.result_corrections_v1,online_tournament_private.result_correction_finance_v1
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER result_correction_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.result_corrections_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER result_correction_finance_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.result_correction_finance_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION public.op_tournament_request_result_correction_v1(p_tournament_id uuid,p_result_revision bigint,
  p_proposed_ranks jsonb,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;r online_tournament_private.results_v1%ROWTYPE;
  c online_tournament_private.result_corrections_v1%ROWTYPE;prior online_tournament_private.result_requests_v1%ROWTYPE;
  ranks jsonb;awards jsonb;affected jsonb;intent jsonb;digest text;proof jsonb;already boolean;
BEGIN
  SELECT club_id INTO club FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  IF p_request_id IS NULL OR p_result_revision IS NULL OR p_reason IS NULL OR length(btrim(p_reason))NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'tournament_result_correction_invalid' USING ERRCODE='22023';END IF;
  ranks:=online_tournament_private.normalize_result_ranks_v1(p_tournament_id,p_proposed_ranks);
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'resultRevision',p_result_revision::text,'ranks',ranks,'reason',btrim(p_reason));
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'correction'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id AND revision=p_result_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_result_correction_revision_stale' USING ERRCODE='40001';END IF;
  IF ranks=(SELECT jsonb_agg(jsonb_build_object('entryId',rank->'entryId','position',rank->'position')ORDER BY(rank->>'position')::int)
    FROM jsonb_array_elements(r.ranked_entries)rank)THEN RAISE EXCEPTION 'tournament_result_correction_no_change' USING ERRCODE='22023';END IF;
  SELECT jsonb_agg(jsonb_build_object('position',(old_award->>'position')::int,'playerId',original->>'playerId',
    'ticketCount',old_award->'ticketCount','cashVnd',old_award->>'cashVnd')ORDER BY(old_award->>'position')::int)
    INTO awards FROM jsonb_array_elements(r.awards)old_award
    JOIN jsonb_array_elements(ranks)rank ON(rank->>'position')::int=(old_award->>'position')::int
    JOIN jsonb_array_elements(r.ranked_entries)original ON original->>'entryId'=rank->>'entryId';
  SELECT coalesce(jsonb_agg(jsonb_build_object('ticketId',t.id,'position',t.award_position,'originalPlayerId',t.winner_player_id,
    'ticketStatus',CASE WHEN EXISTS(SELECT 1 FROM public.satellite_redemption_reversals rev WHERE rev.ticket_id=t.id)THEN 'reversed'ELSE t.status END,
    'destinationEntryId',e.id,'receivedSeatConfirmed',EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=e.id))
    ORDER BY t.serial_no),'[]'::jsonb)INTO affected FROM public.satellite_tickets t
    LEFT JOIN public.tournament_entries e ON e.registration_id=t.registration_id
    WHERE t.source_tournament_id=p_tournament_id AND NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(awards)award WHERE(award->>'playerId')::uuid=t.winner_player_id);
  digest:=md5(jsonb_build_object('resultId',r.result_id,'ranks',ranks,'reason',btrim(p_reason))::text);
  SELECT * INTO c FROM online_tournament_private.result_corrections_v1 WHERE tournament_id=p_tournament_id AND proposal_digest=digest;
  already:=FOUND;
  IF NOT already THEN
    INSERT INTO online_tournament_private.result_corrections_v1(tournament_id,result_id,base_revision,proposed_ranks,proposed_awards,
      affected_tickets,status,reason,proposal_digest,requested_by)
      VALUES(p_tournament_id,r.result_id,r.revision,ranks,awards,affected,
        CASE WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(affected)t WHERE(t->>'receivedSeatConfirmed')::boolean)THEN 'held_after_received_seat'
          WHEN jsonb_array_length(affected)>0 THEN 'ticket_review'ELSE 'td_review'END,btrim(p_reason),digest,actor)RETURNING * INTO c;
  END IF;
  proof:=jsonb_build_object('version',1,'status',c.status,'correctionId',c.correction_id,'tournamentId',p_tournament_id,
    'baseResultId',r.result_id,'baseRevision',r.revision::text,'proposedRanks',c.proposed_ranks,'proposedAwards',c.proposed_awards,
    'affectedTickets',c.affected_tickets,'reason',c.reason,'requestedBy',c.requested_by,
    'requiredRoles',CASE WHEN jsonb_array_length(c.affected_tickets)>0 THEN ' ["td","club_owner","cashier"]'::jsonb ELSE '["td"]'::jsonb END,
    'automaticReissue',false,'alreadyExists',already,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'correction',intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  RETURN proof;
END $$;

CREATE FUNCTION public.op_tournament_hold_ticket_correction_v1(p_club_id uuid,p_correction_id uuid,p_ticket_id uuid,
  p_reason text,p_request_id uuid,p_existing_request_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();c online_tournament_private.result_corrections_v1%ROWTYPE;
  link online_tournament_private.result_correction_finance_v1%ROWTYPE;prior online_tournament_private.result_requests_v1%ROWTYPE;
  req public.satellite_redemption_correction_requests%ROWTYPE;intent jsonb;proof jsonb;request uuid;already boolean;
BEGIN
  IF p_club_id IS NULL OR p_correction_id IS NULL OR p_ticket_id IS NULL OR p_request_id IS NULL
    OR p_reason IS NULL OR length(btrim(p_reason))NOT BETWEEN 8 AND 500 THEN
    RAISE EXCEPTION 'tournament_result_financial_hold_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,p_ticket_id,p_club_id,false);
  SELECT * INTO c FROM online_tournament_private.result_corrections_v1 WHERE correction_id=p_correction_id;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c.affected_tickets)t WHERE(t->>'ticketId')::uuid=p_ticket_id)THEN
    RAISE EXCEPTION 'tournament_result_financial_ticket_mismatch' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=c.tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,p_ticket_id,p_club_id,false);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  intent:=jsonb_build_object('clubId',p_club_id,'correctionId',p_correction_id,'ticketId',p_ticket_id,
    'reason',btrim(p_reason),'existingFinancialRequestId',p_existing_request_id);
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'correction_hold'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_ticket_actor_v1(actor,p_ticket_id,p_club_id,false);
    RETURN prior.receipt||jsonb_build_object('replayed',true,'financialStatus',CASE WHEN EXISTS(
      SELECT 1 FROM public.satellite_redemption_reversals WHERE ticket_id=p_ticket_id)THEN 'reversed'ELSE 'held'END);
  END IF;
  SELECT * INTO link FROM online_tournament_private.result_correction_finance_v1 WHERE correction_id=p_correction_id AND ticket_id=p_ticket_id;
  already:=FOUND;
  IF already AND p_existing_request_id IS NOT NULL AND p_existing_request_id IS DISTINCT FROM link.financial_request_id THEN
    RAISE EXCEPTION 'tournament_result_financial_request_mismatch' USING ERRCODE='22023';END IF;
  IF NOT already THEN
    request:=coalesce(p_existing_request_id,p_request_id);
    IF p_existing_request_id IS NULL THEN
      PERFORM public.satellite_request_redemption_correction_v1(p_ticket_id,btrim(p_reason),request);
    END IF;
    SELECT * INTO req FROM public.satellite_redemption_correction_requests WHERE request_id=request AND ticket_id=p_ticket_id;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.satellite_ticket_value_transfers transfer
      WHERE transfer.id=req.transfer_id AND transfer.ticket_id=p_ticket_id AND transfer.club_id=p_club_id)THEN
      RAISE EXCEPTION 'tournament_result_financial_request_mismatch' USING ERRCODE='23514';END IF;
    INSERT INTO online_tournament_private.result_correction_finance_v1 VALUES(p_correction_id,p_ticket_id,request,actor,btrim(p_reason),clock_timestamp())
      RETURNING * INTO link;
  END IF;
  proof:=jsonb_build_object('version',1,'status','financial_hold_linked','correctionId',p_correction_id,'ticketId',p_ticket_id,
    'financialRequestId',link.financial_request_id,'linkedBy',link.linked_by,'alreadyLinked',already,'automaticReissue',false,
    'financialStatus',CASE WHEN EXISTS(SELECT 1 FROM public.satellite_redemption_reversals WHERE ticket_id=p_ticket_id)THEN 'reversed'ELSE 'held'END,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,c.tournament_id,'correction_hold',intent,proof);
  PERFORM online_tournament_private.assert_ticket_actor_v1(actor,p_ticket_id,p_club_id,false);
  RETURN proof;
END $$;
CREATE FUNCTION online_tournament_private.result_correction_view_v1(p_tournament_id uuid,p_full boolean)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path='' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('correctionId',c.correction_id,'baseRevision',c.base_revision::text,'status',c.status,
    'reason',c.reason,'requestedBy',c.requested_by,'proposedAwards',c.proposed_awards,'affectedTickets',c.affected_tickets,'automaticReissue',false,
    'financialRequests',(SELECT coalesce(jsonb_agg(jsonb_build_object('ticketId',link.ticket_id,'financialRequestId',link.financial_request_id,
      'linkedBy',link.linked_by,'status',CASE WHEN EXISTS(SELECT 1 FROM public.satellite_redemption_reversals rev WHERE rev.ticket_id=link.ticket_id)
        THEN 'reversed'ELSE 'held'END)ORDER BY link.ticket_id),'[]'::jsonb)
      FROM online_tournament_private.result_correction_finance_v1 link WHERE link.correction_id=c.correction_id))
    ||CASE WHEN p_full THEN jsonb_build_object('proposedRanks',c.proposed_ranks)ELSE '{}'::jsonb END ORDER BY c.created_at),'[]'::jsonb)
  FROM online_tournament_private.result_corrections_v1 c WHERE c.tournament_id=p_tournament_id;
$$;
REVOKE ALL ON FUNCTION online_tournament_private.result_correction_view_v1(uuid,boolean)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_request_result_correction_v1(uuid,bigint,jsonb,text,uuid),
  public.op_tournament_hold_ticket_correction_v1(uuid,uuid,uuid,text,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_request_result_correction_v1(uuid,bigint,jsonb,text,uuid),
  public.op_tournament_hold_ticket_correction_v1(uuid,uuid,uuid,text,uuid,uuid)TO authenticated;
COMMIT;
