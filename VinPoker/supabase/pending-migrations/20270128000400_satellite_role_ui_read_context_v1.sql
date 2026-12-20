-- WIP isolated TEST. Explicit table mode, current Floor index and own-card reads.
-- No writer, role attribute, private-table grant or production activation change.
-- Rollback: stop the new UI consumer; these read-only APIs may remain installed.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
  FOR target IN SELECT * FROM(VALUES
    ('online_tournament_private.assert_scope_v1(uuid,uuid,uuid)','7c5352adb6d2b6e513895153b0d8bf54'),
    ('online_tournament_private.can_read_table_v1(uuid)','61ae9468403a4ca81a5e1d2ebd5841c4'),
    ('online_tournament_private.can_read_hand_v1(uuid)','2f19d246f40a71fbf9b01d2203a65db5'),
    ('public.op_tournament_table_state_v1(uuid)','c69a23283c9a51f82bc3d844926919e6'),
    ('public.op_get_my_hole_cards(uuid)','e61b48d6b69f40aa8e3ce6b05d37e62c')
  )p(signature,digest)LOOP
    IF to_regprocedure(target.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature)))IS DISTINCT FROM target.digest THEN
      RAISE EXCEPTION 'tournament_ui_read_parent_drift: %',target.signature;END IF;
  END LOOP;
  -- The explicit mode must preserve the entire existing public table read gate.
  IF(SELECT count(*)FROM pg_policies WHERE schemaname='public'AND tablename='online_poker_tables'AND cmd IN('SELECT','ALL'))<>2
    OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public'AND tablename='online_poker_tables'
      AND policyname='op_tables_select'AND cmd='SELECT'AND roles=ARRAY['public']::name[]
      AND qual='online_tournament_private.can_read_table_v1(id)')
    OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public'AND tablename='online_poker_tables'
      AND policyname='op_tournament_service_read_v1'AND cmd='SELECT'AND roles=ARRAY['service_role']::name[] AND qual='true')THEN
    RAISE EXCEPTION 'tournament_ui_read_table_policy_drift';END IF;
END $parents$;

CREATE FUNCTION public.op_table_play_context_v1(p_table_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();t public.online_poker_tables%ROWTYPE;physical record;context jsonb;result jsonb;entry_status text;
BEGIN
  IF p_table_id IS NULL THEN RAISE EXCEPTION 'table_play_context_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO t FROM public.online_poker_tables WHERE id=p_table_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('version',1,'mode','missing','tableId',p_table_id,'actorId',actor);END IF;
  IF NOT online_tournament_private.can_read_table_v1(p_table_id)THEN
    RAISE EXCEPTION 'table_play_context_not_allowed' USING ERRCODE='42501';END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id)THEN
    context:=public.op_tournament_table_state_v1(p_table_id);
    SELECT tt.id,tt.table_name,tt.table_number INTO physical
      FROM online_tournament_private.physical_tables_v1 p JOIN public.tournament_tables tt
        ON tt.id=p.tournament_table_id AND tt.tournament_id=p.tournament_id
        AND tt.game_table_id=p.game_table_id AND tt.table_session_id=p.table_session_id
      WHERE p.online_table_id=p_table_id AND p.tournament_id=(context->>'tournamentId')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'table_play_context_physical_drift' USING ERRCODE='23514';END IF;
    IF jsonb_typeof(context->'entry')='object'THEN
      SELECT e.status INTO entry_status FROM public.tournament_entries e
        WHERE e.id=(context->'entry'->>'entryId')::uuid AND e.player_id=actor;
      IF NOT FOUND THEN RAISE EXCEPTION 'table_play_context_entry_stale' USING ERRCODE='PT409';END IF;
      context:=jsonb_set(context,'{entry}',context->'entry'||jsonb_build_object('status',entry_status));
    END IF;
    result:=jsonb_build_object('version',1,'mode','tournament','tableId',p_table_id,'actorId',actor,
      'table',jsonb_build_object('id',t.id,'name',physical.table_name,'tableNumber',physical.table_number,'tournamentTableId',physical.id,
        'maxSeats',t.max_seats,'sb',t.sb::text,'bb',t.bb::text,'status',t.status,'clubId',t.club_id),
      'tournament',context,'clock',online_tournament_private.clock_context_v1((context->>'tournamentId')::uuid));
  ELSE
    result:=jsonb_build_object('version',1,'mode','practice','tableId',p_table_id,'actorId',actor);
  END IF;
  IF NOT online_tournament_private.can_read_table_v1(p_table_id)THEN
    RAISE EXCEPTION 'table_play_context_not_allowed' USING ERRCODE='42501';END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.op_table_play_context_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_table_play_context_v1(uuid)TO anon,authenticated;

CREATE FUNCTION public.op_tournament_list_tables_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;name text;rt online_tournament_private.runtimes_v1%ROWTYPE;tables jsonb;
BEGIN
  SELECT t.club_id,t.name INTO club,name FROM public.tournaments t WHERE t.id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR SHARE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR SHARE;
  IF NOT FOUND THEN
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
    RETURN jsonb_build_object('version',1,'status','not_prepared','actorId',actor,'clubId',club,'tournamentId',p_tournament_id,'tournamentName',name,'tables','[]'::jsonb);
  END IF;
  IF rt.club_id IS DISTINCT FROM club THEN RAISE EXCEPTION 'tournament_ui_read_club_drift' USING ERRCODE='23514';END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('tableId',b.online_table_id,'tableEpoch',b.table_epoch::text,
    'name',tt.table_name,'tableNumber',tt.table_number,'status',t.status,'maxSeats',t.max_seats,
    'tournamentTableId',p.tournament_table_id,'tableSessionId',p.table_session_id)ORDER BY b.online_table_id),'[]'::jsonb)
    INTO tables FROM online_tournament_private.table_bindings_v1 b
    JOIN public.online_poker_tables t ON t.id=b.online_table_id AND t.club_id=club
    JOIN online_tournament_private.physical_tables_v1 p ON p.online_table_id=b.online_table_id AND p.tournament_id=rt.tournament_id
    JOIN public.tournament_tables tt ON tt.id=p.tournament_table_id AND tt.tournament_id=p.tournament_id
      AND tt.game_table_id=p.game_table_id AND tt.table_session_id=p.table_session_id
    WHERE b.tournament_id=p_tournament_id;
  IF jsonb_array_length(tables)<>(SELECT count(*)FROM online_tournament_private.table_bindings_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_ui_read_binding_drift' USING ERRCODE='23514';END IF;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,club);
  RETURN jsonb_build_object('version',1,'status','prepared','actorId',actor,'clubId',club,'tournamentId',p_tournament_id,
    'tournamentName',name,'phase',rt.phase,'runtimeEpoch',rt.runtime_epoch::text,'rules',rt.rules,'tables',tables);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_list_tables_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_list_tables_v1(uuid)TO authenticated;

CREATE FUNCTION public.op_tournament_get_my_hole_cards_v1(p_hand_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour uuid;tab uuid;result jsonb;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
    RAISE EXCEPTION 'tournament_ui_read_actor_changed' USING ERRCODE='42501';END IF;
  SELECT m.tournament_id,m.online_table_id INTO tour,tab FROM online_tournament_private.round_tables_v1 m WHERE m.hand_id=p_hand_id;
  IF tour IS NULL OR NOT online_tournament_private.can_read_hand_v1(p_hand_id)THEN
    RAISE EXCEPTION 'tournament_ui_read_hand_not_allowed' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=tab FOR SHARE;
  IF actor IS DISTINCT FROM auth.uid()OR NOT online_tournament_private.can_read_hand_v1(p_hand_id)THEN
    RAISE EXCEPTION 'tournament_ui_read_hand_not_allowed' USING ERRCODE='42501';END IF;
  result:=public.op_get_my_hole_cards(p_hand_id);
  IF actor IS DISTINCT FROM auth.uid()OR NOT online_tournament_private.can_read_hand_v1(p_hand_id)THEN
    RAISE EXCEPTION 'tournament_ui_read_hand_not_allowed' USING ERRCODE='42501';END IF;
  RETURN result||jsonb_build_object('actorId',actor,'handId',p_hand_id);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_get_my_hole_cards_v1(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_my_hole_cards_v1(uuid,uuid)TO authenticated;
COMMIT;
