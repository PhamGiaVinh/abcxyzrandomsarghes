-- CRITICAL draft: current actor/club result controls over frozen392/394 parents.
-- TEST qualification pending. No production permission or historical-row rewrite.
BEGIN;
DO $parents$ DECLARE p record;BEGIN
 FOR p IN SELECT * FROM(VALUES
 ('public.op_get_tournament_result_v1(uuid)','3ed65b8d6a97f19bad0900cffc44647e'),
 ('public.op_tournament_lock_result_v1(uuid,uuid,bigint,jsonb,text,uuid)','1316a13763c7f59e838e12c47283561b'),
 ('public.op_tournament_close_result_v1(uuid,bigint,text,uuid)','66c23f3ffb0e79977b0ac6f57dd49950'),
 ('public.op_tournament_issue_result_v1(uuid,bigint,uuid)','c1531b57ae960eefe46cd50dcc5166b5'),
 ('online_tournament_private.assert_scope_v1(uuid,uuid,uuid)','7c5352adb6d2b6e513895153b0d8bf54'),
 ('online_tournament_private.assert_result_close_actor_v1(uuid,uuid)','ced89b8f016f77d7a8bc14631edcf115'),
 ('online_tournament_private.normalize_result_ranks_v1(uuid,jsonb)','e5f2017a9617d4133fcc9fec17a3c78c'))x(signature,digest)LOOP
  IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'tournament_result_controls_parent_drift: %',p.signature;END IF;
 END LOOP;
 FOR p IN SELECT * FROM(VALUES
 ('online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text)'),
 ('public.op_tournament_get_result_controls_v1(uuid,uuid,uuid)'),
 ('public.op_tournament_lock_result_v2(uuid,uuid,bigint,jsonb,text,uuid,uuid,uuid)'),
 ('public.op_tournament_close_result_v2(uuid,bigint,text,uuid,uuid,uuid)'),
 ('public.op_tournament_issue_result_v2(uuid,bigint,uuid,uuid,uuid)'),
 ('public.op_tournament_get_result_receipt_v1(uuid,text,jsonb,uuid,uuid,uuid)'))x(signature)LOOP
  IF to_regprocedure(p.signature)IS NOT NULL THEN RAISE EXCEPTION 'tournament_result_controls_collision: %',p.signature;END IF;
 END LOOP;
END $parents$;

CREATE FUNCTION online_tournament_private.assert_result_actor_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid,p_operation text)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_expected_actor_id OR p_expected_club_id IS NULL
  OR NOT EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 r JOIN public.tournaments t ON t.id=r.tournament_id
   AND t.club_id=r.club_id WHERE r.tournament_id=p_tournament_id AND r.club_id=p_expected_club_id)THEN
  RAISE EXCEPTION 'tournament_result_actor_or_club_changed' USING ERRCODE='42501';END IF;
 IF p_operation='close'THEN
  PERFORM online_tournament_private.assert_result_close_actor_v1(p_expected_actor_id,p_tournament_id);
 ELSIF p_operation='read'AND NOT(EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR public.is_club_floor(p_expected_actor_id,p_expected_club_id))THEN
  PERFORM online_tournament_private.assert_result_close_actor_v1(p_expected_actor_id,p_tournament_id);
 ELSIF p_operation IN('read','lock','issue')THEN
  PERFORM online_tournament_private.assert_scope_v1(p_expected_actor_id,p_tournament_id,p_expected_club_id);
 ELSE RAISE EXCEPTION 'tournament_result_operation_invalid' USING ERRCODE='22023';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_get_result_controls_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;roster jsonb;c jsonb;r jsonb;proof jsonb;floor_allowed boolean;close_allowed boolean;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 raw:=public.op_get_tournament_result_v1(p_tournament_id);
 -- The parent retains its runtime share lock and hides TD case data from Cashier.
 SELECT coalesce(jsonb_agg(jsonb_build_object('entryId',saved.entry_id,'playerId',saved.player_id,
  'displayName',profile.display_name,'status',e.status,'stack',e.current_stack::text,'position',e.finished_place)
  ORDER BY saved.entry_id),'[]'::jsonb)INTO roster
  FROM online_tournament_private.entries_v1 saved
  JOIN public.tournament_entries e ON e.id=saved.entry_id AND e.tournament_id=saved.tournament_id AND e.player_id=saved.player_id
  LEFT JOIN public.profiles profile ON profile.id=saved.player_id WHERE saved.tournament_id=p_tournament_id;
 IF jsonb_array_length(roster)<>(SELECT count(*)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
  RAISE EXCEPTION 'tournament_result_entry_drift' USING ERRCODE='23514';END IF;
 floor_allowed:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR public.is_club_floor(p_expected_actor_id,p_expected_club_id);
 close_allowed:=EXISTS(SELECT 1 FROM public.clubs WHERE id=p_expected_club_id AND owner_id=p_expected_actor_id)
  OR EXISTS(SELECT 1 FROM public.club_cashiers WHERE club_id=p_expected_club_id AND user_id=p_expected_actor_id);
 c:=nullif(raw->'case','null'::jsonb);r:=nullif(raw->'result','null'::jsonb);
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'tournamentId',p_tournament_id,
  'phase',raw->'phase','runtimeEpoch',raw->'runtimeEpoch','entries',roster,
  'case',CASE WHEN c IS NULL THEN NULL ELSE jsonb_build_object('caseId',c->'case_id','roundNo',c->>'round_no',
   'runtimeEpoch',c->>'runtime_epoch','ticketTotal',c->'ticket_total','survivorCount',c->'survivor_count',
   'needsTd',c->'needs_td','survivors',c->'survivors','candidates',c->'candidates')END,
  'result',CASE WHEN r IS NULL THEN NULL ELSE jsonb_build_object('resultId',r->'result_id','revision',r->>'revision',
   'caseId',r->'case_id','runtimeEpochBefore',r->>'runtime_epoch_before','runtimeEpochAfter',r->>'runtime_epoch_after',
   'rankedEntries',r->'ranked_entries','awards',r->'awards','reason',r->'reason','lockedBy',r->'locked_by','lockedAt',r->'locked_at')END,
  'financiallyClosed',nullif(raw->'closeReport','null'::jsonb)IS NOT NULL,'issued',raw->'issued',
  'canLock',floor_allowed AND raw->>'phase'='awaiting_td'AND r IS NULL AND c IS NOT NULL,
  'canClose',close_allowed AND r IS NOT NULL AND nullif(raw->'closeReport','null'::jsonb)IS NULL,
  'canIssue',floor_allowed AND r IS NOT NULL AND nullif(raw->'closeReport','null'::jsonb)IS NOT NULL AND raw->>'issued'='false');
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'read');
 RETURN proof;
END $$;

CREATE FUNCTION public.op_tournament_lock_result_v2(p_tournament_id uuid,p_case_id uuid,p_runtime_epoch bigint,p_ranked_entries jsonb,
 p_reason text,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'lock');
 proof:=public.op_tournament_lock_result_v1(p_tournament_id,p_case_id,p_runtime_epoch,p_ranked_entries,p_reason,p_request_id);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'lock');
 RETURN jsonb_build_object('version',1,'operation','lock','actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status','confirmed','result',proof);
END $$;
CREATE FUNCTION public.op_tournament_close_result_v2(p_tournament_id uuid,p_result_revision bigint,p_reason text,p_request_id uuid,
 p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'close');
 proof:=public.op_tournament_close_result_v1(p_tournament_id,p_result_revision,p_reason,p_request_id);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'close');
 RETURN jsonb_build_object('version',1,'operation','close','actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status','confirmed','result',proof);
END $$;
CREATE FUNCTION public.op_tournament_issue_result_v2(p_tournament_id uuid,p_result_revision bigint,p_request_id uuid,
 p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'issue');
 proof:=public.op_tournament_issue_result_v1(p_tournament_id,p_result_revision,p_request_id);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'issue');
 RETURN jsonb_build_object('version',1,'operation','issue','actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status','confirmed','result',proof);
END $$;

CREATE FUNCTION public.op_tournament_get_result_receipt_v1(p_tournament_id uuid,p_operation text,p_payload jsonb,p_request_id uuid,
 p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE prior online_tournament_private.result_requests_v1%ROWTYPE;proof jsonb;has_prior boolean;cannot_lock boolean;
BEGIN
 IF p_operation IS NULL OR p_operation NOT IN('lock','close','issue')OR p_request_id IS NULL
  OR jsonb_typeof(p_payload)IS DISTINCT FROM 'object'OR pg_column_size(p_payload)>1048576 THEN
  RAISE EXCEPTION 'tournament_result_receipt_invalid' USING ERRCODE='22023';END IF;
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,p_operation);
 PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR SHARE;
 PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR SHARE;
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,p_operation);
 SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=p_expected_actor_id AND request_id=p_request_id;
 has_prior:=FOUND;
 IF has_prior AND(prior.tournament_id IS DISTINCT FROM p_tournament_id OR prior.operation IS DISTINCT FROM p_operation
  OR prior.payload IS DISTINCT FROM p_payload)THEN
  RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
 -- A missing original lock can never execute once this immutable unique result
 -- exists. Parent/runtime share locks wait for any original lock transaction.
 cannot_lock:=NOT has_prior AND p_operation='lock'AND EXISTS(
  SELECT 1 FROM online_tournament_private.runtimes_v1 rt JOIN online_tournament_private.results_v1 r ON r.tournament_id=rt.tournament_id
   WHERE rt.tournament_id=p_tournament_id AND rt.phase='complete');
 proof:=jsonb_build_object('version',1,'operation',p_operation,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,
  'tournamentId',p_tournament_id,'requestId',p_request_id,'status',CASE WHEN has_prior THEN 'confirmed'WHEN cannot_lock THEN 'not_applied'ELSE 'missing'END,
  'reason',CASE WHEN cannot_lock THEN 'result_already_locked'ELSE NULL END,'result',CASE WHEN has_prior THEN prior.receipt ELSE NULL END);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,p_operation);
 RETURN proof;
END $$;

REVOKE ALL ON FUNCTION public.op_tournament_get_result_controls_v1(uuid,uuid,uuid),
 public.op_tournament_lock_result_v2(uuid,uuid,bigint,jsonb,text,uuid,uuid,uuid),
 public.op_tournament_close_result_v2(uuid,bigint,text,uuid,uuid,uuid),
 public.op_tournament_issue_result_v2(uuid,bigint,uuid,uuid,uuid),
 public.op_tournament_get_result_receipt_v1(uuid,text,jsonb,uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_result_controls_v1(uuid,uuid,uuid),
 public.op_tournament_lock_result_v2(uuid,uuid,bigint,jsonb,text,uuid,uuid,uuid),
 public.op_tournament_close_result_v2(uuid,bigint,text,uuid,uuid,uuid),
 public.op_tournament_issue_result_v2(uuid,bigint,uuid,uuid,uuid),
 public.op_tournament_get_result_receipt_v1(uuid,text,jsonb,uuid,uuid,uuid)TO authenticated;
COMMIT;
