-- CLI scaffold20261208023517; reserve after private classifier054000.
-- Same public ABI and v2 revision syntax. Historical cohorts retain exact
-- previews/revisions; V04 revisions bind deposits, commits and allocations.
-- No money/history rewrite or flag change. Hold intake before rollback;
-- retain this contract while V04 source/locked-plan history exists.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$
DECLARE item record; actual text;
BEGIN
 IF current_user<>'postgres' OR to_regprocedure('private.satellite_v04_source_evidence_v1(uuid)') IS NOT NULL THEN
   RAISE EXCEPTION 'v04_satellite_source_parent_drift';
 END IF;
 FOR item IN SELECT * FROM (VALUES
  ('private.satellite_registration_pool_row_v2(uuid)','2f51637e6da62656f21be92c71e5c646'),
  ('public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)','5b37eae653d280f1f36357ecfe34f23f'),
  ('public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)','46757e137b7b71f5e30e6d7901c62c43'),
  ('private.satellite_cashier_movement_phase_v1()','20db7d8faf625e04dfc0f43cd8f8c2c4')
 ) p(signature,hash) LOOP
  SELECT md5(replace(pg_get_functiondef(oid),chr(13),'')) INTO actual
   FROM pg_proc WHERE oid=to_regprocedure(item.signature);
  IF actual IS DISTINCT FROM item.hash THEN
   RAISE EXCEPTION 'v04_satellite_source_parent_drift: %',item.signature;
  END IF;
 END LOOP;
END $parent$;

CREATE FUNCTION private.satellite_v04_source_evidence_v1(p_source uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.tournaments%ROWTYPE; deposits jsonb; commits jsonb;
 allocations jsonb; unmatched jsonb; late_count bigint; evidence jsonb;
BEGIN
 SELECT * INTO t FROM public.tournaments WHERE id=p_source;
 -- Old V04 deposits have no phase marker. Derive only their original position
 -- against the explicit cutoff, without backfilling immutable movement rows.
 WITH funding AS (
  SELECT m.*,i.id intent_id,i.club_id intent_club,i.tournament_id intent_tour,
   coalesce(m.satellite_funding_phase,CASE WHEN t.registration_closed_at IS NOT NULL
    AND m.created_at>t.registration_closed_at THEN 'late' ELSE 'open' END) phase
  FROM public.cashier_buyin_movements m
  LEFT JOIN private.v04_intents_v1 i ON i.id=m.v04_intent_id
  WHERE m.purpose='buyin_deposit_v2'
   AND (m.tournament_id=p_source OR i.tournament_id=p_source)
 ) SELECT
  coalesce(jsonb_agg(jsonb_build_object('id',id,'intent',v04_intent_id,
   'club',club_id,'tour',tournament_id,'amount',amount,'applied',applied_amount,
   'method',method,'bank',bank_transaction_id,'phase',phase) ORDER BY id)
   FILTER(WHERE phase<>'late'),'[]'::jsonb),
  coalesce(jsonb_agg(jsonb_build_object('movementId',id,'reason','v04_funding_scope_mismatch') ORDER BY id)
   FILTER(WHERE intent_id IS NULL OR intent_club IS DISTINCT FROM t.club_id
    OR club_id IS DISTINCT FROM intent_club OR tournament_id IS DISTINCT FROM intent_tour
    OR intent_tour IS DISTINCT FROM p_source OR direction IS DISTINCT FROM 'in'
    OR registration_id IS NOT NULL OR refund_id IS NOT NULL),'[]'::jsonb),
  count(*) FILTER(WHERE phase='late') INTO deposits,unmatched,late_count FROM funding;
 SELECT coalesce(jsonb_agg(jsonb_build_object('intent',c.intent_id,'registration',c.registration_id,
   'total',c.total_pay,'waived',c.free_rake_awarded,'club',i.club_id,
   'tour',i.tournament_id,'player',i.player_id,'quoteHash',i.quote_hash) ORDER BY c.intent_id),'[]'::jsonb)
 INTO commits FROM private.v04_commits_v1 c JOIN private.v04_intents_v1 i ON i.id=c.intent_id
 JOIN public.tournament_registrations r ON r.id=c.registration_id
 WHERE i.tournament_id=p_source OR r.tournament_id=p_source;
 SELECT coalesce(jsonb_agg(jsonb_build_object('intent',a.intent_id,'movement',a.movement_id,
  'amount',a.amount) ORDER BY a.intent_id,a.movement_id),'[]'::jsonb)
 INTO allocations FROM private.v04_allocations_v1 a JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id
 JOIN private.v04_intents_v1 i ON i.id=c.intent_id
 JOIN public.tournament_registrations r ON r.id=c.registration_id
 WHERE i.tournament_id=p_source OR r.tournament_id=p_source;
 IF deposits<>'[]'::jsonb OR commits<>'[]'::jsonb OR unmatched<>'[]'::jsonb THEN
  evidence:=jsonb_build_object('protocol','v04_allocations_v1','deposits',deposits,
   'commits',commits,'allocations',allocations,'unmatched',unmatched);
 END IF;
 RETURN jsonb_build_object('evidence',evidence,'unmatched',unmatched,'lateCount',late_count);
END $$;
REVOKE ALL ON FUNCTION private.satellite_v04_source_evidence_v1(uuid)
 FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE definition text; anchor text; replacement text; signature text;
BEGIN
 -- Resolve deposit ownership from the immutable intent before the original
 -- tournament lock/phase logic. Legacy adjustments and buyins are unchanged.
 signature:='private.satellite_cashier_movement_phase_v1()';
 SELECT replace(pg_get_functiondef(signature::regprocedure),chr(13),'') INTO definition;
 anchor:=$a$  IF NEW.registration_id IS NULL THEN$a$;
 replacement:=$r$  IF NEW.purpose='buyin_deposit_v2' THEN
    SELECT i.tournament_id INTO v_reg_tour FROM private.v04_intents_v1 i
    WHERE i.id=NEW.v04_intent_id AND i.club_id=NEW.club_id
      AND i.tournament_id=NEW.tournament_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'satellite_v04_deposit_scope_invalid' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.registration_id IS NULL THEN$r$;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'v04_satellite_phase_anchor_drift'; END IF;
 definition:=replace(definition,anchor,replacement);
 anchor:=$a$  SELECT r.tournament_id INTO v_reg_tour FROM public.tournament_registrations r
    WHERE r.id=NEW.registration_id;$a$;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'v04_satellite_phase_registration_anchor_drift'; END IF;
 EXECUTE replace(definition,anchor,$r$  IF NEW.purpose IS DISTINCT FROM 'buyin_deposit_v2' THEN
    SELECT r.tournament_id INTO v_reg_tour FROM public.tournament_registrations r
      WHERE r.id=NEW.registration_id;
  END IF;$r$);

 -- Preserve the existing public entrypoints, actor checks and lock ordering.
 FOREACH signature IN ARRAY ARRAY['public.satellite_source_funding_preview_v1(uuid,uuid,jsonb)',
  'public.satellite_source_funding_preview_v2(uuid,uuid,jsonb)'] LOOP
  SELECT replace(pg_get_functiondef(signature::regprocedure),chr(13),'') INTO definition;
  anchor:='private.satellite_registration_pool_row_v1(';
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'v04_satellite_classifier_call_drift: %',signature; END IF;
  definition:=replace(definition,anchor,'private.satellite_registration_pool_row_v2(');
  anchor:='pg_catalog.md5(pg_catalog.jsonb_build_object(';
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'v04_satellite_revision_hash_drift: %',signature; END IF;
  definition:=replace(definition,anchor,'pg_catalog.md5((pg_catalog.jsonb_build_object(');
  IF signature LIKE '%preview_v1(%' THEN
   anchor:=$a$  )::text);$a$;
   replacement:=$r$  ) || CASE WHEN private.satellite_v04_source_evidence_v1(p_source_tournament_id)->'evidence'
     IS DISTINCT FROM 'null'::jsonb THEN jsonb_build_object('v04Source',
       private.satellite_v04_source_evidence_v1(p_source_tournament_id)->'evidence')
     ELSE '{}'::jsonb END)::text);$r$;
  ELSE
   definition:=replace(definition,E'  v_late_count bigint;',E'  v_late_count bigint;\n  v04 jsonb;');
   anchor:=$a$  v_revision := 'v2:'$a$;
   replacement:=$r$  v04:=private.satellite_v04_source_evidence_v1(p_source_tournament_id);
  IF jsonb_array_length(v04->'unmatched')>0 THEN
    v_preview:=v_preview || jsonb_build_object('state','NOT_READY',
      'reason','SOURCE_MOVEMENT_UNMATCHED','sourcePoolVnd',NULL,'feeVnd',NULL,
      'issues',coalesce(v_preview->'issues','[]'::jsonb)||(v04->'unmatched'));
    v_unmatched_count:=v_unmatched_count+jsonb_array_length(v04->'unmatched');
  END IF;
  v_late_count:=v_late_count+(v04->>'lateCount')::bigint;
  v_revision := 'v2:'$r$;
   IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'v04_satellite_revision_start_drift'; END IF;
   definition:=replace(definition,anchor,replacement);
   anchor:=$a$  )::text);$a$;
   replacement:=$r$  ) || CASE WHEN v04->'evidence' IS DISTINCT FROM 'null'::jsonb
     THEN jsonb_build_object('v04Source',v04->'evidence') ELSE '{}'::jsonb END)::text);$r$;
  END IF;
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'v04_satellite_revision_anchor_drift: %',signature; END IF;
  EXECUTE replace(definition,anchor,replacement);
 END LOOP;
END $patch$;
COMMIT;
