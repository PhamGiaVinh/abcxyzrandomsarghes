-- CRITICAL pending only. Depends on accepted 392/397/408-413 lineage, not timestamp order.
-- Adds actor/club fences and a code-free correction read; no result/financial history rewrite.
BEGIN;
DO $parents$ DECLARE p record; BEGIN
 FOR p IN SELECT * FROM (VALUES
 ('public.op_get_tournament_result_v1(uuid)','3ed65b8d6a97f19bad0900cffc44647e'),
 ('public.op_tournament_request_result_correction_v1(uuid,bigint,jsonb,text,uuid)','586c389a0c99112273d1cec3da81b43a'),
 ('public.op_tournament_hold_ticket_correction_v1(uuid,uuid,uuid,text,uuid,uuid)','d73942c84ef3635246ccc93a77fe5a12'),
 ('online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text)','71904514add90377666a903cfc591e04'),
 ('online_tournament_private.assert_ticket_actor_v1(uuid,uuid,uuid,boolean)','4ccfe5f987e6040e122bc1ee801ddf98')) x(signature,digest) LOOP
  IF to_regprocedure(p.signature) IS NULL OR md5(replace(pg_get_functiondef(to_regprocedure(p.signature)),chr(13),'')) IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'result_correction_controls_parent_drift: %',p.signature;
  END IF;
 END LOOP;
 FOR p IN SELECT * FROM (VALUES
 ('public.op_tournament_get_corrections_v1(uuid,uuid,uuid)'),
 ('public.op_tournament_request_result_correction_v2(uuid,bigint,jsonb,text,uuid,uuid,uuid)'),
 ('public.op_tournament_hold_ticket_correction_v2(uuid,uuid,uuid,text,uuid,uuid,uuid,uuid)')) x(signature) LOOP
  IF to_regprocedure(p.signature) IS NOT NULL THEN RAISE EXCEPTION 'result_correction_controls_collision: %',p.signature; END IF;
 END LOOP;
END $parents$;

CREATE FUNCTION public.op_tournament_get_corrections_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;proof jsonb;can_propose boolean;can_link boolean;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 raw:=public.op_get_tournament_result_v1(p_tournament_id);
 can_propose:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR public.is_club_floor(p_expected_actor_id,p_expected_club_id);
 can_link:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR EXISTS(SELECT 1 FROM public.club_cashiers WHERE club_id=p_expected_club_id AND user_id=p_expected_actor_id);
 -- Deliberate allow-list: never forward issuance/private ticket codes or full close report.
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'phase',raw->'phase','runtimeEpoch',raw->>'runtimeEpoch',
  'resultId',raw->'result'->'result_id','resultRevision',raw->'result'->>'revision',
  'canPropose',can_propose,'canLink',can_link,'corrections',raw->'corrections');
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 RETURN proof;
END $$;

CREATE FUNCTION public.op_tournament_request_result_correction_v2(p_tournament_id uuid,p_result_revision bigint,
 p_proposed_ranks jsonb,p_reason text,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'lock');
 proof:=public.op_tournament_request_result_correction_v1(p_tournament_id,p_result_revision,p_proposed_ranks,p_reason,p_request_id);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'lock');
 RETURN jsonb_build_object('version',1,'operation','correction','actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status','confirmed','proposal',proof);
END $$;

CREATE FUNCTION public.op_tournament_hold_ticket_correction_v2(p_tournament_id uuid,p_correction_id uuid,p_ticket_id uuid,
 p_reason text,p_request_id uuid,p_existing_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 PERFORM online_tournament_private.assert_ticket_actor_v1(p_expected_actor_id,p_ticket_id,p_expected_club_id,false);
 IF NOT EXISTS(SELECT 1 FROM online_tournament_private.result_corrections_v1 c
  JOIN public.satellite_tickets t ON t.source_tournament_id=c.tournament_id AND t.id=p_ticket_id
  WHERE c.correction_id=p_correction_id AND c.tournament_id=p_tournament_id) THEN
  RAISE EXCEPTION 'result_correction_controls_tournament_mismatch' USING ERRCODE='22023';
 END IF;
 proof:=public.op_tournament_hold_ticket_correction_v1(p_expected_club_id,p_correction_id,p_ticket_id,p_reason,p_request_id,p_existing_request_id);
 PERFORM online_tournament_private.assert_ticket_actor_v1(p_expected_actor_id,p_ticket_id,p_expected_club_id,false);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 RETURN jsonb_build_object('version',1,'operation','correction_hold','actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status','confirmed','link',proof);
END $$;

REVOKE ALL ON FUNCTION public.op_tournament_get_corrections_v1(uuid,uuid,uuid),
 public.op_tournament_request_result_correction_v2(uuid,bigint,jsonb,text,uuid,uuid,uuid),
 public.op_tournament_hold_ticket_correction_v2(uuid,uuid,uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_corrections_v1(uuid,uuid,uuid),
 public.op_tournament_request_result_correction_v2(uuid,bigint,jsonb,text,uuid,uuid,uuid),
 public.op_tournament_hold_ticket_correction_v2(uuid,uuid,uuid,text,uuid,uuid,uuid,uuid) TO authenticated;
COMMIT;
