-- CRITICAL draft410: recoverable current-actor/club-fenced ticket handover/redemption.
-- Canonical392 parents retain all money,price,re-entry and seat decisions. Never persist a bearer code.
BEGIN;
DO $parents$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.satellite_verify_ticket_v2(uuid,uuid)','63a4fb2aad08d45ae3ea3646181ef204'),('public.satellite_redeem_ticket_v2(uuid,uuid,uuid,uuid,uuid)','06d8fb897c7eb03d69ffaff97f43a155'),('public.satellite_get_redemption_receipt_v2(uuid,uuid)','29b295c37ac45894d71f98c875763536'),('public.satellite_get_issuance_v1(uuid)','bc7715d4c246f1e6eaec3da762fce1f5'),('online_tournament_private.assert_ticket_actor_v1(uuid,uuid,uuid,boolean)','4ccfe5f987e6040e122bc1ee801ddf98'),('online_tournament_private.effective_redemption_v1(uuid)','47cbeb2b431caade9131f0c3693dd070'),('online_tournament_private.assert_result_actor_v1(uuid,uuid,uuid,text)','71904514add90377666a903cfc591e04'),('online_tournament_private.freeze_v1()','46fdba7a80785fc1ade6d7f4b02497a0'),('extensions.digest(text,text)','95de9cf8798b911a1fe38c27bdb570de'),('public.op_tournament_get_result_controls_v1(uuid,uuid,uuid)','3951be0539c884ab6fd89db2f24f2d65'))x(signature,digest)LOOP IF to_regprocedure(p.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.signature)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'ticket_controls_parent_drift: %',p.signature;END IF;END LOOP;FOR p IN SELECT * FROM(VALUES ('online_tournament_private.ticket_control_actor_v1(uuid,uuid,uuid)'),('online_tournament_private.ticket_control_payload_v1(jsonb)'),('online_tournament_private.ticket_control_proof_v1(uuid,uuid,uuid,jsonb)'),('public.op_satellite_verify_ticket_v1(uuid,uuid,uuid)'),('public.op_satellite_get_bearer_choices_v1(uuid,text,uuid,uuid)'),('public.op_satellite_redeem_ticket_v1(uuid,jsonb,uuid,uuid,uuid)'),('public.op_satellite_get_redemption_receipt_v1(jsonb,uuid,uuid,uuid)'),('public.op_tournament_get_issued_tickets_v1(uuid,uuid,uuid)'))x(signature)LOOP IF to_regprocedure(p.signature)IS NOT NULL THEN RAISE EXCEPTION 'ticket_controls_api_collision: %',p.signature;END IF;END LOOP;IF to_regclass('online_tournament_private.ticket_control_requests_v1')IS NOT NULL THEN RAISE EXCEPTION 'ticket_controls_receipt_collision';END IF;END $parents$;
CREATE TABLE online_tournament_private.ticket_control_requests_v1(
 actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
 ticket_id uuid NOT NULL REFERENCES public.satellite_tickets(id),club_id uuid NOT NULL REFERENCES public.clubs(id),
 target_tournament_id uuid NOT NULL REFERENCES public.tournaments(id),payload jsonb NOT NULL,
 status text NOT NULL CHECK(status IN('confirmed','rejected')),receipt jsonb NOT NULL,reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,request_id),
 CHECK(jsonb_typeof(payload)='object'AND pg_column_size(payload)<=4096),
 CHECK((status='rejected')=(reason IS NOT NULL))
);
ALTER TABLE online_tournament_private.ticket_control_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.ticket_control_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ticket_control_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.ticket_control_requests_v1
 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.ticket_control_actor_v1(p_ticket_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_expected_actor_id OR p_expected_club_id IS NULL THEN
  RAISE EXCEPTION 'satellite_ticket_actor_changed' USING ERRCODE='42501';END IF;
 PERFORM online_tournament_private.assert_ticket_actor_v1(p_expected_actor_id,p_ticket_id,p_expected_club_id,false);
END $$;
CREATE FUNCTION online_tournament_private.ticket_control_payload_v1(p_intent jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF jsonb_typeof(p_intent)IS DISTINCT FROM 'object'OR pg_column_size(p_intent)>4096
  OR(SELECT count(*)FROM jsonb_object_keys(p_intent))<>5
  OR NOT(p_intent?&ARRAY['ticketId','targetTournamentId','codeHash','redeemedForPlayerId','sourceEntryId'])
  OR jsonb_typeof(p_intent->'ticketId')IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'targetTournamentId')IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'redeemedForPlayerId')IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'codeHash')IS DISTINCT FROM 'string'
  OR(p_intent->>'codeHash')!~'^[a-f0-9]{64}$'
  OR jsonb_typeof(p_intent->'sourceEntryId')NOT IN('null','string')THEN
  RAISE EXCEPTION 'satellite_ticket_intent_invalid' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('ticketId',(p_intent->>'ticketId')::uuid,'targetTournamentId',(p_intent->>'targetTournamentId')::uuid,
  'codeHash',p_intent->>'codeHash','redeemedForPlayerId',(p_intent->>'redeemedForPlayerId')::uuid,
  'sourceEntryId',(p_intent->>'sourceEntryId')::uuid);
END $$;
CREATE FUNCTION online_tournament_private.ticket_control_proof_v1(p_actor_id uuid,p_club_id uuid,p_request_id uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE prior online_tournament_private.ticket_control_requests_v1%ROWTYPE;effective jsonb;found_prior boolean;
BEGIN
 SELECT * INTO prior FROM online_tournament_private.ticket_control_requests_v1 WHERE actor_id=p_actor_id AND request_id=p_request_id;
 found_prior:=FOUND;
 IF found_prior AND(prior.club_id IS DISTINCT FROM p_club_id OR prior.payload IS DISTINCT FROM p_payload)THEN
  RAISE EXCEPTION 'satellite_ticket_intent_conflict' USING ERRCODE='22023';END IF;
 IF found_prior AND prior.status='confirmed'THEN
  effective:=online_tournament_private.effective_redemption_v1(prior.ticket_id);
  IF effective IS NULL THEN RAISE EXCEPTION 'satellite_redeem_receipt_unavailable' USING ERRCODE='55000';END IF;
 END IF;
 RETURN jsonb_build_object('version',1,'operation','redeem','actorId',p_actor_id,'clubId',p_club_id,'requestId',p_request_id,
  'ticketId',p_payload->'ticketId','targetTournamentId',p_payload->'targetTournamentId','payload',p_payload,
  'status',CASE WHEN found_prior THEN prior.status ELSE 'missing'END,'reason',prior.reason,
  'originalReceipt',CASE WHEN found_prior AND prior.status='confirmed'THEN prior.receipt ELSE NULL END,
  'effectiveReceipt',effective);
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.ticket_control_actor_v1(uuid,uuid,uuid),
 online_tournament_private.ticket_control_payload_v1(jsonb),online_tournament_private.ticket_control_proof_v1(uuid,uuid,uuid,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_satellite_verify_ticket_v1(p_code uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;ticket uuid;proof jsonb;
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'satellite_ticket_actor_changed' USING ERRCODE='42501';END IF;
 raw:=public.satellite_verify_ticket_v2(p_expected_club_id,p_code);ticket:=(raw->>'ticketId')::uuid;
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket,p_expected_actor_id,p_expected_club_id);
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'ticketId',ticket,
  'codeHash',encode(extensions.digest(p_code::text,'sha256'),'hex'),'status',raw->'status','serial',raw->'serial',
  'winnerPlayerId',raw->'winnerPlayerId','winnerName',(SELECT display_name FROM public.profiles WHERE user_id=(raw->>'winnerPlayerId')::uuid),
  'targetTournamentId',raw->'targetTournamentId','targetTournamentName',(SELECT name FROM public.tournaments WHERE id=(raw->>'targetTournamentId')::uuid AND club_id=p_expected_club_id),
  'targetEntryPriceVnd',raw->'targetEntryPriceVnd','targetBuyInVnd',raw->'targetBuyInVnd','targetFeeVnd',raw->'targetFeeVnd',
  'redeemedForPlayerId',raw->'redeemedForPlayerId','effectiveReceipt',raw->'effectiveReceipt');
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket,p_expected_actor_id,p_expected_club_id);
 RETURN proof;
END $$;

CREATE FUNCTION public.op_satellite_get_bearer_choices_v1(p_ticket_id uuid,p_query text,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.satellite_tickets%ROWTYPE;choices jsonb;proof jsonb;
BEGIN
 PERFORM online_tournament_private.ticket_control_actor_v1(p_ticket_id,p_expected_actor_id,p_expected_club_id);
 IF p_query IS NULL OR length(btrim(p_query))>80 OR length(btrim(p_query))=1 THEN
  RAISE EXCEPTION 'satellite_bearer_query_invalid' USING ERRCODE='22023';END IF;
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=p_ticket_id;
 PERFORM 1 FROM public.tournaments WHERE id=ticket.target_tournament_id AND club_id=p_expected_club_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'satellite_ticket_club_mismatch' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('playerId',candidate.user_id,'displayName',candidate.display_name,
  'entryMode',CASE WHEN latest.id IS NULL THEN 'fresh'WHEN latest.status='busted'THEN 'reentry'ELSE 'unavailable'END,
  'sourceEntryId',CASE WHEN latest.status='busted'THEN latest.id ELSE NULL END,
  'latestEntryNumber',latest.entry_no,'latestEntryStatus',latest.status)ORDER BY candidate.display_name,candidate.user_id),'[]'::jsonb)
 INTO choices FROM(SELECT user_id,display_name FROM public.profiles
  WHERE CASE WHEN btrim(p_query)=''THEN user_id=ticket.winner_player_id ELSE display_name ILIKE '%'||btrim(p_query)||'%'END
  ORDER BY display_name,user_id LIMIT 20)candidate
 LEFT JOIN LATERAL(SELECT id,entry_no,status FROM public.tournament_entries
  WHERE tournament_id=ticket.target_tournament_id AND player_id=candidate.user_id ORDER BY entry_no DESC,id DESC LIMIT 1)latest ON true;
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'ticketId',p_ticket_id,
  'targetTournamentId',ticket.target_tournament_id,'query',btrim(p_query),'choices',choices);
 PERFORM online_tournament_private.ticket_control_actor_v1(p_ticket_id,p_expected_actor_id,p_expected_club_id);
 RETURN proof;
END $$;

CREATE FUNCTION public.op_satellite_get_redemption_receipt_v1(p_intent jsonb,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload jsonb;ticket public.satellite_tickets%ROWTYPE;proof jsonb;
 legacy public.satellite_redemption_requests%ROWTYPE;canonical jsonb;reason text;
BEGIN
 payload:=online_tournament_private.ticket_control_payload_v1(p_intent);
 IF p_request_id IS NULL THEN RAISE EXCEPTION 'satellite_ticket_request_invalid' USING ERRCODE='22023';END IF;
 PERFORM online_tournament_private.ticket_control_actor_v1((payload->>'ticketId')::uuid,p_expected_actor_id,p_expected_club_id);
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=(payload->>'ticketId')::uuid;
 -- Serialize resolution with dispatch, then fence secret changes while recording
 -- a terminal refusal. A delayed dispatch must observe the same immutable proof.
 PERFORM 1 FROM public.tournaments WHERE id=ticket.target_tournament_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('satellite-ticket-control:'||p_expected_actor_id::text||':'||p_request_id::text,0));
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=ticket.id FOR SHARE;
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket.id,p_expected_actor_id,p_expected_club_id);
 proof:=online_tournament_private.ticket_control_proof_v1(p_expected_actor_id,p_expected_club_id,p_request_id,payload);
 IF proof->>'status'='missing'THEN
  SELECT * INTO legacy FROM public.satellite_redemption_requests WHERE request_id=p_request_id;
  IF FOUND THEN
   IF legacy.actor_id IS DISTINCT FROM p_expected_actor_id OR legacy.ticket_id IS DISTINCT FROM ticket.id THEN
    reason:='satellite_redeem_request_conflict';
   ELSIF ticket.target_tournament_id IS DISTINCT FROM(payload->>'targetTournamentId')::uuid
    OR NOT EXISTS(SELECT 1 FROM public.tournament_registrations r JOIN public.tournament_entries e ON e.registration_id=r.id
     WHERE r.id=(legacy.response->>'registrationId')::uuid AND e.id=(legacy.response->>'entryId')::uuid
      AND r.tournament_id=ticket.target_tournament_id AND r.club_id=p_expected_club_id
      AND r.player_id=(payload->>'redeemedForPlayerId')::uuid AND e.player_id=r.player_id AND e.tournament_id=r.tournament_id
      AND r.source_entry_id IS NOT DISTINCT FROM(payload->>'sourceEntryId')::uuid)THEN
    reason:='satellite_redeem_effective_intent_conflict';
   ELSE
    -- Recover the actual pre-existing parent receipt before interpreting a
    -- changed/voided code. Never label a committed canonical request unapplied.
    canonical:=public.satellite_get_redemption_receipt_v2(p_expected_club_id,p_request_id);
    IF canonical IS NULL OR(canonical->>'ticketId')::uuid IS DISTINCT FROM ticket.id THEN
     RAISE EXCEPTION 'satellite_redeem_receipt_unavailable' USING ERRCODE='55000';END IF;
    canonical:=legacy.response||jsonb_build_object('clubId',p_expected_club_id,'effectiveRequestId',legacy.request_id,
     'redeemedBy',legacy.actor_id,'status','redeemed','reversalRequestId',NULL);
   END IF;
  ELSIF ticket.target_tournament_id IS DISTINCT FROM(payload->>'targetTournamentId')::uuid THEN
   reason:='satellite_ticket_target_changed';
  ELSIF ticket.status='voided'OR payload->>'codeHash'IS DISTINCT FROM encode(extensions.digest(ticket.redemption_code::text,'sha256'),'hex')THEN
   reason:='satellite_ticket_not_current';
  END IF;
  IF reason IS NOT NULL OR canonical IS NOT NULL THEN
   INSERT INTO online_tournament_private.ticket_control_requests_v1(actor_id,request_id,ticket_id,club_id,target_tournament_id,payload,status,receipt,reason)
   VALUES(p_expected_actor_id,p_request_id,ticket.id,p_expected_club_id,ticket.target_tournament_id,payload,
    CASE WHEN reason IS NULL THEN 'confirmed'ELSE 'rejected'END,coalesce(canonical,'{}'::jsonb),reason);
   proof:=online_tournament_private.ticket_control_proof_v1(p_expected_actor_id,p_expected_club_id,p_request_id,payload);
  END IF;
 END IF;
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket.id,p_expected_actor_id,p_expected_club_id);
 RETURN proof;
END $$;

CREATE FUNCTION public.op_satellite_redeem_ticket_v1(p_current_code uuid,p_intent jsonb,p_request_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload jsonb;ticket public.satellite_tickets%ROWTYPE;proof jsonb;canonical jsonb;
 prior online_tournament_private.ticket_control_requests_v1%ROWTYPE;status text:='confirmed';reason text;
BEGIN
 payload:=online_tournament_private.ticket_control_payload_v1(p_intent);
 IF p_request_id IS NULL OR p_current_code IS NULL OR payload->>'codeHash'IS DISTINCT FROM encode(extensions.digest(p_current_code::text,'sha256'),'hex')THEN
  RAISE EXCEPTION 'satellite_ticket_code_hash_changed' USING ERRCODE='22023';END IF;
 PERFORM online_tournament_private.ticket_control_actor_v1((payload->>'ticketId')::uuid,p_expected_actor_id,p_expected_club_id);
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=(payload->>'ticketId')::uuid;
 -- Match canonical redemption: actual target parent first, then our receipt lock.
 PERFORM 1 FROM public.tournaments WHERE id=ticket.target_tournament_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('satellite-ticket-control:'||p_expected_actor_id::text||':'||p_request_id::text,0));
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket.id,p_expected_actor_id,p_expected_club_id);
 SELECT * INTO prior FROM online_tournament_private.ticket_control_requests_v1 WHERE actor_id=p_expected_actor_id AND request_id=p_request_id;
 IF FOUND THEN
  proof:=online_tournament_private.ticket_control_proof_v1(p_expected_actor_id,p_expected_club_id,p_request_id,payload);
  PERFORM online_tournament_private.ticket_control_actor_v1(ticket.id,p_expected_actor_id,p_expected_club_id);RETURN proof;
 END IF;
 BEGIN
  IF ticket.target_tournament_id IS DISTINCT FROM(payload->>'targetTournamentId')::uuid THEN
   RAISE EXCEPTION 'satellite_ticket_target_changed' USING ERRCODE='22023';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.satellite_tickets WHERE id=ticket.id AND redemption_code=p_current_code)
   AND NOT EXISTS(SELECT 1 FROM public.satellite_redemption_requests WHERE request_id=p_request_id
    AND actor_id=p_expected_actor_id AND ticket_id=ticket.id)THEN
   RAISE EXCEPTION 'satellite_ticket_not_current' USING ERRCODE='22023';END IF;
  canonical:=public.satellite_redeem_ticket_v2(p_expected_club_id,p_current_code,p_request_id,
   (payload->>'redeemedForPlayerId')::uuid,(payload->>'sourceEntryId')::uuid);
  IF(canonical->>'ticketId')::uuid IS DISTINCT FROM ticket.id OR(canonical->>'redeemedForPlayerId')::uuid IS DISTINCT FROM(payload->>'redeemedForPlayerId')::uuid
   OR NOT EXISTS(SELECT 1 FROM public.tournament_registrations r JOIN public.tournament_entries e ON e.registration_id=r.id
    WHERE r.id=(canonical->>'registrationId')::uuid AND e.id=(canonical->>'entryId')::uuid
    AND r.tournament_id=ticket.target_tournament_id AND r.club_id=p_expected_club_id
    AND r.player_id=(payload->>'redeemedForPlayerId')::uuid AND e.player_id=r.player_id AND e.tournament_id=r.tournament_id
    AND r.source_entry_id IS NOT DISTINCT FROM(payload->>'sourceEntryId')::uuid)THEN
   RAISE EXCEPTION 'satellite_ticket_receipt_mismatch' USING ERRCODE='23514';END IF;
 EXCEPTION WHEN SQLSTATE '22023'OR SQLSTATE '23505'OR SQLSTATE '23514'OR SQLSTATE '55000'THEN
  IF SQLERRM NOT IN('satellite_redeem_request_conflict','satellite_ticket_not_current','satellite_ticket_or_target_not_ready',
   'satellite_player_already_seated','satellite_initial_entry_already_exists','satellite_reentry_not_eligible',
   'satellite_reentry_confirm_unavailable','satellite_redeem_effective_intent_conflict','satellite_ticket_target_changed')THEN RAISE;END IF;
  status:='rejected';reason:=SQLERRM;canonical:='{}'::jsonb;
 END;
 INSERT INTO online_tournament_private.ticket_control_requests_v1(actor_id,request_id,ticket_id,club_id,target_tournament_id,payload,status,receipt,reason)
 VALUES(p_expected_actor_id,p_request_id,ticket.id,p_expected_club_id,ticket.target_tournament_id,payload,status,canonical,reason);
 proof:=online_tournament_private.ticket_control_proof_v1(p_expected_actor_id,p_expected_club_id,p_request_id,payload);
 PERFORM online_tournament_private.ticket_control_actor_v1(ticket.id,p_expected_actor_id,p_expected_club_id);
 RETURN proof;
END $$;

CREATE FUNCTION public.op_tournament_get_issued_tickets_v1(p_tournament_id uuid,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE raw jsonb;tickets jsonb;r online_tournament_private.results_v1%ROWTYPE;proof jsonb;
BEGIN
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'issue');
 PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR SHARE;
 PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id AND phase='complete'FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'satellite_issued_result_unavailable' USING ERRCODE='55000';END IF;
 raw:=public.satellite_get_issuance_v1(p_tournament_id);
 IF raw->>'issued'IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'satellite_issued_result_unavailable' USING ERRCODE='55000';END IF;
 SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('ticketId',t.id,'serial',item->'serial','position',item->'position',
  'winnerPlayerId',t.winner_player_id,'winnerName',profile.display_name,'code',item->'code','status',item->'status',
  'targetTournamentId',t.target_tournament_id,'targetTournamentName',target.name)ORDER BY(item->>'position')::int,t.id),'[]'::jsonb)
 INTO tickets FROM jsonb_array_elements(raw->'tickets')item
 JOIN public.satellite_tickets t ON t.id=(item->>'id')::uuid AND t.source_tournament_id=p_tournament_id AND t.club_id=p_expected_club_id
 JOIN public.tournaments target ON target.id=t.target_tournament_id AND target.club_id=p_expected_club_id
 LEFT JOIN public.profiles profile ON profile.user_id=t.winner_player_id;
 IF jsonb_array_length(tickets)<>(raw->>'ticketTotal')::int THEN RAISE EXCEPTION 'satellite_issued_ticket_scope_drift' USING ERRCODE='23514';END IF;
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'tournamentId',p_tournament_id,
  'resultId',r.result_id,'resultRevision',r.revision::text,'tickets',tickets);
 PERFORM online_tournament_private.assert_result_actor_v1(p_tournament_id,p_expected_actor_id,p_expected_club_id,'issue');
 RETURN proof;
END $$;

REVOKE ALL ON FUNCTION public.op_satellite_verify_ticket_v1(uuid,uuid,uuid),
 public.op_satellite_get_bearer_choices_v1(uuid,text,uuid,uuid),
 public.op_satellite_redeem_ticket_v1(uuid,jsonb,uuid,uuid,uuid),
 public.op_satellite_get_redemption_receipt_v1(jsonb,uuid,uuid,uuid),
 public.op_tournament_get_issued_tickets_v1(uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_satellite_verify_ticket_v1(uuid,uuid,uuid),
 public.op_satellite_get_bearer_choices_v1(uuid,text,uuid,uuid),
 public.op_satellite_redeem_ticket_v1(uuid,jsonb,uuid,uuid,uuid),
 public.op_satellite_get_redemption_receipt_v1(jsonb,uuid,uuid,uuid),
 public.op_tournament_get_issued_tickets_v1(uuid,uuid,uuid)TO authenticated;
COMMIT;
