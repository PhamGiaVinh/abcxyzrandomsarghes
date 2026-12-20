-- CRITICAL: actor expectation boundary for the existing immutable TD decision.
-- Isolated TEST qualification required. No production apply approved.
BEGIN;
DO $parents$
DECLARE p record;
BEGIN
 FOR p IN SELECT * FROM(VALUES
  ('public.op_tournament_get_blind_placement_v1(uuid)','a6660a0c415b150e3e62299f39357529'),
  ('public.op_tournament_confirm_blind_placement_v1(uuid,bigint,bigint,bigint,bigint,integer,text,uuid)','8444161c6154d9bf624a60b8b3eef1cd')
 )x(signature,digest)LOOP
  IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'tournament_blind_actor_parent_drift: %',p.signature;END IF;
 END LOOP;
 IF to_regprocedure('public.op_tournament_get_blind_placement_v2(uuid,uuid)')IS NOT NULL
  OR to_regprocedure('public.op_tournament_confirm_blind_placement_v2(uuid,bigint,bigint,bigint,bigint,integer,text,uuid,uuid)')IS NOT NULL THEN
  RAISE EXCEPTION 'tournament_blind_actor_api_collision';END IF;
END $parents$;

CREATE FUNCTION public.op_tournament_get_blind_placement_v2(p_table_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();result jsonb;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_blind_actor_changed' USING ERRCODE='42501';END IF;
 result:=public.op_tournament_get_blind_placement_v1(p_table_id);
 RETURN result||jsonb_build_object('actorId',actor);
END $$;

CREATE FUNCTION public.op_tournament_confirm_blind_placement_v2(p_table_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,
 p_round_no bigint,p_expected_hand_no bigint,p_button_seat integer,p_reason text,p_request_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();result jsonb;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_blind_actor_changed' USING ERRCODE='42501';END IF;
 -- The pinned parent rechecks current Floor/owner scope before and after its
 -- parent, runtime, binding and immutable request waits; no duplicate write path.
 result:=public.op_tournament_confirm_blind_placement_v1(p_table_id,p_runtime_epoch,p_table_epoch,
  p_round_no,p_expected_hand_no,p_button_seat,p_reason,p_request_id);
 IF result->>'actorId'IS DISTINCT FROM actor::text OR result->>'tableId'IS DISTINCT FROM p_table_id::text
  OR result->>'requestId'IS DISTINCT FROM p_request_id::text THEN
  RAISE EXCEPTION 'tournament_blind_actor_receipt_drift' USING ERRCODE='23514';END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_get_blind_placement_v2(uuid,uuid),
 public.op_tournament_confirm_blind_placement_v2(uuid,bigint,bigint,bigint,bigint,integer,text,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_blind_placement_v2(uuid,uuid),
 public.op_tournament_confirm_blind_placement_v2(uuid,bigint,bigint,bigint,bigint,integer,text,uuid,uuid)
 TO authenticated;
COMMIT;
