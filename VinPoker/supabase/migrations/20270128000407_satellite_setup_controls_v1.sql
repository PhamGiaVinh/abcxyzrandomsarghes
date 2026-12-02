-- CRITICAL draft: actor/club-fenced setup UI contracts over frozen390/393/406.
-- No production permission. Qualify real runtime, original receipts and rollback before freeze.
BEGIN;
DO $parents$ DECLARE p record;BEGIN
 FOR p IN SELECT * FROM(VALUES
 ('online_tournament_private.assert_scope_v1(uuid,uuid,uuid)','7c5352adb6d2b6e513895153b0d8bf54'),
 ('online_tournament_private.valid_rules_v1(jsonb)','5e70385068008fb20d44f4a4e5762896'),
 ('online_tournament_private.prepare_v1(uuid,jsonb,uuid)','5aee700c152c23922127c08c10596d31'),
 ('online_tournament_private.freeze_v1()','46fdba7a80785fc1ade6d7f4b02497a0'),
 ('public.op_tournament_prepare_v1(uuid,jsonb,uuid)','f3e4d3c8784e7c703e2193e8fd58ca29'),
 ('public.op_tournament_open_canonical_tables_v1(uuid,uuid)','3c4a3a174ec0fb1cd506a0e89ba8c7ad'),
 ('public.op_tournament_activate_v1(uuid,uuid)','b6743d1e515500065b6ce7239825e3b0'),
 ('public.op_tournament_list_tables_v1(uuid)','93062599cdc67d947b072699987bd247'))x(signature,digest)LOOP
  IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'tournament_setup_parent_drift: %',p.signature;END IF;
 END LOOP;
 FOR p IN SELECT * FROM(VALUES
 ('online_tournament_private.assert_setup_actor_v1(uuid,uuid,uuid)'),
 ('online_tournament_private.setup_levels_v1(uuid)'),
 ('online_tournament_private.resolve_setup_v1(uuid,text,jsonb,uuid,uuid,uuid)'),
 ('public.op_tournament_get_setup_v1(uuid,uuid,uuid)'),
 ('public.op_tournament_prepare_v2(uuid,jsonb,uuid,uuid,uuid)'),
 ('public.op_tournament_open_canonical_tables_v2(uuid,uuid,uuid,uuid)'),
 ('public.op_tournament_activate_v2(uuid,uuid,uuid,uuid)'))x(signature)LOOP
  IF to_regprocedure(p.signature)IS NOT NULL THEN RAISE EXCEPTION 'tournament_setup_api_collision: %',p.signature;END IF;
 END LOOP;
 IF to_regclass('online_tournament_private.setup_requests_v1')IS NOT NULL THEN RAISE EXCEPTION 'tournament_setup_receipt_collision';END IF;
END $parents$;

CREATE TABLE online_tournament_private.setup_requests_v1(
 actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
 tournament_id uuid NOT NULL REFERENCES public.tournaments(id),club_id uuid NOT NULL REFERENCES public.clubs(id),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),receipt jsonb NOT NULL CHECK(jsonb_typeof(receipt)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.setup_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.setup_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER setup_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.setup_requests_v1
 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.assert_setup_actor_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_setup_actor_changed' USING ERRCODE='42501';END IF;
 PERFORM online_tournament_private.assert_scope_v1(p_expected_actor_id,p_tournament_id,p_expected_club_id);
END $$;
CREATE FUNCTION online_tournament_private.setup_levels_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('level',l.level_number,'smallBlind',l.small_blind::text,
  'bigBlind',l.big_blind::text,'ante',l.ante::text,'durationSeconds',l.duration_minutes::bigint*60,
  'isBreak',l.is_break)ORDER BY l.level_number,l.id),'[]'::jsonb)
 FROM public.tournament_levels l WHERE l.tournament_id=p_tournament_id
$$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_setup_actor_v1(uuid,uuid,uuid),online_tournament_private.setup_levels_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_get_setup_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.tournaments%ROWTYPE;r online_tournament_private.runtimes_v1%ROWTYPE;levels jsonb;result jsonb;
BEGIN
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 SELECT * INTO t FROM public.tournaments WHERE id=p_tournament_id FOR SHARE;
 SELECT * INTO r FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR SHARE;
 PERFORM 1 FROM public.tournament_levels WHERE tournament_id=p_tournament_id ORDER BY level_number,id FOR SHARE;
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 levels:=online_tournament_private.setup_levels_v1(p_tournament_id);
 result:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'tournamentId',p_tournament_id,
  'phase',coalesce(r.phase,'not_prepared'),'runtimeEpoch',r.runtime_epoch::text,'rules',r.rules,
  'levels',levels,'levelsReady',online_tournament_private.valid_rules_v1(jsonb_build_object(
   'version','online-tournament-rules-v1','engineVersion','ge-1.7','buttonPolicy','dead-button-v1',
   'anteMode','big-blind','shortStackPriority','blinds_first','maxSeats',2,'levels',levels)),
  'startingStack',t.starting_stack::text,'liveStatus',t.live_status,'tournamentStatus',t.status,
  'sourceClosed',t.registration_closed_at IS NOT NULL AND t.satellite_cutoff_fenced_at IS NOT NULL,
  'confirmedEntryCount',(SELECT count(*)FROM public.tournament_entries e JOIN public.tournament_registrations reg ON reg.id=e.registration_id
   WHERE e.tournament_id=p_tournament_id AND reg.tournament_id=e.tournament_id AND reg.club_id=p_expected_club_id
    AND reg.player_id=e.player_id AND reg.status='confirmed'AND(reg.total_pay=0 OR reg.cashier_paid_at IS NOT NULL)
    AND e.status IN('registered','seated')),
  'physicalTableCount',(SELECT count(*)FROM public.tournament_tables WHERE tournament_id=p_tournament_id AND status='active'),
  'boundTableCount',(SELECT count(*)FROM online_tournament_private.table_bindings_v1 WHERE tournament_id=p_tournament_id),
  'fundingLocked',EXISTS(SELECT 1 FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id
    AND club_id=p_expected_club_id AND lock_request_id IS NOT NULL AND source_preview_revision IS NOT NULL),
  'activated',EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id));
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 RETURN result;
END $$;

CREATE FUNCTION online_tournament_private.resolve_setup_v1(p_tournament_id uuid,p_operation text,p_rules jsonb,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE result jsonb;payload jsonb;prior online_tournament_private.setup_requests_v1%ROWTYPE;target uuid;item uuid;
BEGIN
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 IF p_request_id IS NULL OR p_operation IS NULL OR p_operation NOT IN('prepare','open_tables','activate')
  OR(p_operation='prepare')IS DISTINCT FROM(p_rules IS NOT NULL)THEN
  RAISE EXCEPTION 'tournament_setup_intent_invalid' USING ERRCODE='22023';END IF;
 -- Match canonical funding/activation parent lock order; never take source before a lower target.
 SELECT target_tournament_id INTO target FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id;
 FOR item IN SELECT id FROM public.tournaments WHERE id IN(p_tournament_id,target)ORDER BY id LOOP
  PERFORM 1 FROM public.tournaments WHERE id=item FOR UPDATE;
 END LOOP;
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_setup:'||p_expected_actor_id||':'||p_request_id,0));
 payload:=jsonb_build_object('tournamentId',p_tournament_id,'clubId',p_expected_club_id,'operation',p_operation,'rules',p_rules);
 SELECT * INTO prior FROM online_tournament_private.setup_requests_v1 WHERE actor_id=p_expected_actor_id AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM payload THEN RAISE EXCEPTION 'tournament_setup_intent_conflict' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
  RETURN prior.receipt||jsonb_build_object('replayed',true);
 END IF;
 BEGIN
  IF p_operation='prepare'THEN
   IF NOT EXISTS(SELECT 1 FROM online_tournament_private.prepare_requests_v1 WHERE actor_id=p_expected_actor_id AND request_id=p_request_id)THEN
    PERFORM 1 FROM public.tournament_levels WHERE tournament_id=p_tournament_id ORDER BY level_number,id FOR SHARE;
    PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
    IF p_rules->'levels'IS DISTINCT FROM online_tournament_private.setup_levels_v1(p_tournament_id)THEN
     RAISE EXCEPTION 'tournament_setup_levels_changed' USING ERRCODE='PT409';END IF;
   END IF;
   result:=public.op_tournament_prepare_v1(p_tournament_id,p_rules,p_request_id);
  ELSIF p_operation='open_tables'THEN
   result:=public.op_tournament_open_canonical_tables_v1(p_tournament_id,p_request_id);
  ELSE
   result:=public.op_tournament_activate_v1(p_tournament_id,p_request_id);
  END IF;
 EXCEPTION WHEN SQLSTATE 'PT409' OR check_violation OR unique_violation OR invalid_parameter_value THEN
  -- The parent subtransaction has rolled back. Only known business refusals get
  -- a durable terminal proof; unexpected constraints/errors still fail visibly.
  IF SQLERRM!~'^tournament_[a-z0-9_]+$'THEN RAISE;END IF;
  result:=jsonb_build_object('version',1,'status','rejected','actorId',p_expected_actor_id,'tournamentId',p_tournament_id,
   'requestId',p_request_id,'replayed',false,'reason',SQLERRM,'rules',p_rules);
 END;
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 result:=result||jsonb_build_object('operation',p_operation,'clubId',p_expected_club_id);
 INSERT INTO online_tournament_private.setup_requests_v1(actor_id,request_id,tournament_id,club_id,payload,receipt)
  VALUES(p_expected_actor_id,p_request_id,p_tournament_id,p_expected_club_id,payload,result);
 PERFORM online_tournament_private.assert_setup_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.resolve_setup_v1(uuid,text,jsonb,uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_prepare_v2(p_tournament_id uuid,p_rules jsonb,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 SELECT online_tournament_private.resolve_setup_v1(p_tournament_id,'prepare',p_rules,p_request_id,p_expected_actor_id,p_expected_club_id)
$$;
CREATE FUNCTION public.op_tournament_open_canonical_tables_v2(p_tournament_id uuid,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 SELECT online_tournament_private.resolve_setup_v1(p_tournament_id,'open_tables',NULL,p_request_id,p_expected_actor_id,p_expected_club_id)
$$;
CREATE FUNCTION public.op_tournament_activate_v2(p_tournament_id uuid,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 SELECT online_tournament_private.resolve_setup_v1(p_tournament_id,'activate',NULL,p_request_id,p_expected_actor_id,p_expected_club_id)
$$;
REVOKE ALL ON FUNCTION public.op_tournament_get_setup_v1(uuid,uuid,uuid),public.op_tournament_prepare_v2(uuid,jsonb,uuid,uuid,uuid),
 public.op_tournament_open_canonical_tables_v2(uuid,uuid,uuid,uuid),public.op_tournament_activate_v2(uuid,uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_setup_v1(uuid,uuid,uuid),public.op_tournament_prepare_v2(uuid,jsonb,uuid,uuid,uuid),
 public.op_tournament_open_canonical_tables_v2(uuid,uuid,uuid,uuid),public.op_tournament_activate_v2(uuid,uuid,uuid,uuid)TO authenticated;
COMMIT;
