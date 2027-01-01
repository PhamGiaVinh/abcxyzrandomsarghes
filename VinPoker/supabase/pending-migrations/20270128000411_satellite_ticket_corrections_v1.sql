-- CRITICAL draft411. Canonical held requests and owner-only unused reversals.
-- No bearer code, financial calculation or changed played-entry policy.
BEGIN;
DO $pins$ DECLARE p record;BEGIN
 FOR p IN SELECT * FROM(VALUES
 ('public.satellite_request_redemption_correction_v1(uuid,text,uuid)','57a5dd9003d22171a12897cb358fc119'),
 ('public.satellite_approve_redemption_reversal_v1(uuid,uuid,text,uuid)','d659a2bcb6cbe761a9becabf98b10399'),
 ('online_tournament_private.effective_redemption_v1(uuid)','47cbeb2b431caade9131f0c3693dd070'),
 ('online_tournament_private.freeze_v1()','46fdba7a80785fc1ade6d7f4b02497a0'),
 ('online_tournament_private.ticket_control_actor_v1(uuid,uuid,uuid)','9f8995dabc69776b1bdb2a9218b4ce58'))x(sig,digest)LOOP
  IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN
   RAISE EXCEPTION 'ticket_correction_parent_drift: %',p.sig;END IF;
 END LOOP;
 FOR p IN SELECT * FROM(VALUES
 ('online_tournament_private.correction_actor_v1(uuid,uuid,uuid,boolean)'),
 ('online_tournament_private.correction_payload_v1(text,jsonb)'),
 ('online_tournament_private.correction_parent_proof_v1(text,jsonb,uuid,uuid)'),
 ('online_tournament_private.correction_control_proof_v1(text,jsonb,uuid,uuid,uuid)'),
 ('public.op_satellite_resolve_correction_v1(text,jsonb,uuid,text,uuid,uuid)'),
 ('public.op_satellite_get_correction_queue_v1(uuid,uuid,integer)'))x(sig)LOOP
  IF to_regprocedure(p.sig)IS NOT NULL THEN RAISE EXCEPTION 'ticket_correction_api_collision: %',p.sig;END IF;
 END LOOP;
 IF to_regclass('online_tournament_private.correction_control_requests_v1')IS NOT NULL THEN
  RAISE EXCEPTION 'ticket_correction_receipt_collision';END IF;
END $pins$;

CREATE TABLE online_tournament_private.correction_control_requests_v1(
 actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
 club_id uuid NOT NULL REFERENCES public.clubs(id),ticket_id uuid NOT NULL REFERENCES public.satellite_tickets(id),
 operation text NOT NULL CHECK(operation IN('request','approve')),payload jsonb NOT NULL,
 status text NOT NULL CHECK(status IN('confirmed','rejected')),receipt jsonb NOT NULL,reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,request_id),
 CHECK(jsonb_typeof(payload)='object'AND pg_column_size(payload)<=4096),CHECK((status='rejected')=(reason IS NOT NULL))
);
ALTER TABLE online_tournament_private.correction_control_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.correction_control_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER correction_control_receipt_frozen_v1 BEFORE UPDATE OR DELETE
 ON online_tournament_private.correction_control_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.correction_actor_v1(p_actor uuid,p_club uuid,p_ticket uuid,p_owner_only boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE is_owner boolean;
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_actor OR p_club IS NULL THEN
  RAISE EXCEPTION 'satellite_correction_actor_changed' USING ERRCODE='42501';END IF;
 SELECT owner_id=p_actor INTO is_owner FROM public.clubs WHERE id=p_club;
 IF is_owner IS NULL OR(p_owner_only AND NOT is_owner)
  OR(NOT is_owner AND NOT public.is_club_cashier(p_actor,p_club))THEN
  RAISE EXCEPTION 'satellite_correction_actor_not_allowed' USING ERRCODE='42501';END IF;
 IF p_ticket IS NOT NULL THEN PERFORM online_tournament_private.ticket_control_actor_v1(p_ticket,p_actor,p_club);END IF;
 RETURN is_owner;
END $$;
CREATE FUNCTION online_tournament_private.correction_payload_v1(p_operation text,p_intent jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN
 IF p_operation IS NULL OR p_operation NOT IN('request','approve')OR jsonb_typeof(p_intent)IS DISTINCT FROM 'object'
  OR pg_column_size(p_intent)>4096 OR(SELECT count(*)FROM jsonb_object_keys(p_intent))<>3
  OR NOT(p_intent?&ARRAY['ticketId','correctionRequestId','reason'])
  OR jsonb_typeof(p_intent->'ticketId')IS DISTINCT FROM 'string'
  OR jsonb_typeof(p_intent->'reason')IS DISTINCT FROM 'string'
  OR length(btrim(p_intent->>'reason'))NOT BETWEEN 8 AND 500
  OR(p_operation='request'AND jsonb_typeof(p_intent->'correctionRequestId')IS DISTINCT FROM 'null')
  OR(p_operation='approve'AND jsonb_typeof(p_intent->'correctionRequestId')IS DISTINCT FROM 'string')THEN
  RAISE EXCEPTION 'satellite_correction_intent_invalid' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('ticketId',(p_intent->>'ticketId')::uuid,
  'correctionRequestId',(p_intent->>'correctionRequestId')::uuid,'reason',btrim(p_intent->>'reason'));
END $$;
CREATE FUNCTION online_tournament_private.correction_parent_proof_v1(p_operation text,p_payload jsonb,p_actor uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE held public.satellite_redemption_correction_requests%ROWTYPE;reversed public.satellite_redemption_reversals%ROWTYPE;
BEGIN
 IF p_operation='request'THEN
  SELECT * INTO held FROM public.satellite_redemption_correction_requests WHERE request_id=p_request;
  IF NOT FOUND THEN RETURN NULL;END IF;
  IF held.actor_id IS DISTINCT FROM p_actor OR held.ticket_id IS DISTINCT FROM(p_payload->>'ticketId')::uuid
   OR held.reason IS DISTINCT FROM p_payload->>'reason'THEN
   RAISE EXCEPTION 'satellite_correction_intent_conflict' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('status','held','ticketId',held.ticket_id,'requestId',held.request_id,
   'requestedBy',held.actor_id,'reason',held.reason,'recordedAt',held.created_at);
 END IF;
 SELECT * INTO reversed FROM public.satellite_redemption_reversals WHERE request_id=p_request;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF reversed.actor_id IS DISTINCT FROM p_actor OR reversed.ticket_id IS DISTINCT FROM(p_payload->>'ticketId')::uuid
  OR reversed.correction_request_id IS DISTINCT FROM(p_payload->>'correctionRequestId')::uuid
  OR reversed.approved_reason IS DISTINCT FROM p_payload->>'reason'THEN
  RAISE EXCEPTION 'satellite_correction_intent_conflict' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('status','reversed','ticketId',reversed.ticket_id,'requestId',reversed.request_id,
  'correctionRequestId',reversed.correction_request_id,'registrationId',reversed.registration_id,'entryId',reversed.entry_id,
  'seatId',reversed.seat_id,'receiptId',reversed.receipt_id,'approvedBy',reversed.actor_id,'reason',reversed.approved_reason,
  'recordedAt',reversed.created_at,'targetDebitVnd',reversed.target_debit_vnd::text,'sourceCreditVnd',reversed.source_credit_vnd::text);
END $$;
CREATE FUNCTION online_tournament_private.correction_control_proof_v1(p_operation text,p_payload jsonb,p_actor uuid,p_club uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE prior online_tournament_private.correction_control_requests_v1%ROWTYPE;present boolean;effective jsonb;
BEGIN
 SELECT * INTO prior FROM online_tournament_private.correction_control_requests_v1 WHERE actor_id=p_actor AND request_id=p_request;
 present:=FOUND;
 IF present AND(prior.club_id IS DISTINCT FROM p_club OR prior.operation IS DISTINCT FROM p_operation OR prior.payload IS DISTINCT FROM p_payload)THEN
  RAISE EXCEPTION 'satellite_correction_intent_conflict' USING ERRCODE='22023';END IF;
 IF present THEN effective:=online_tournament_private.effective_redemption_v1(prior.ticket_id);END IF;
 RETURN jsonb_build_object('version',1,'operation',p_operation,'actorId',p_actor,'clubId',p_club,'requestId',p_request,
  'ticketId',p_payload->'ticketId','payload',p_payload,'status',CASE WHEN present THEN prior.status ELSE 'missing'END,
  'reason',prior.reason,'originalReceipt',CASE WHEN present AND prior.status='confirmed'THEN prior.receipt ELSE NULL END,
  'effectiveReceipt',effective);
END $$;

CREATE FUNCTION public.op_satellite_resolve_correction_v1(p_operation text,p_intent jsonb,p_request_id uuid,p_action text,p_expected_actor_id uuid,p_expected_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload jsonb;ticket public.satellite_tickets%ROWTYPE;proof jsonb;canonical jsonb;reason text;
BEGIN
 payload:=online_tournament_private.correction_payload_v1(p_operation,p_intent);
 IF p_request_id IS NULL OR p_action IS NULL OR p_action NOT IN('apply','read')THEN
  RAISE EXCEPTION 'satellite_correction_request_invalid' USING ERRCODE='22023';END IF;
 PERFORM online_tournament_private.correction_actor_v1(p_expected_actor_id,p_expected_club_id,(payload->>'ticketId')::uuid,p_operation='approve');
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=(payload->>'ticketId')::uuid;
 -- Match the canonical unused-reversal reg -> target -> ticket lock order.
 PERFORM 1 FROM public.tournament_registrations WHERE id=ticket.registration_id FOR UPDATE;
 PERFORM 1 FROM public.tournaments WHERE id=ticket.target_tournament_id FOR UPDATE;
 SELECT * INTO ticket FROM public.satellite_tickets WHERE id=ticket.id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('satellite-correction-control:'||p_expected_actor_id::text||':'||p_request_id::text,0));
 PERFORM online_tournament_private.correction_actor_v1(p_expected_actor_id,p_expected_club_id,ticket.id,p_operation='approve');
 proof:=online_tournament_private.correction_control_proof_v1(p_operation,payload,p_expected_actor_id,p_expected_club_id,p_request_id);
 IF proof->>'status'='missing'THEN
  canonical:=online_tournament_private.correction_parent_proof_v1(p_operation,payload,p_expected_actor_id,p_request_id);
  IF canonical IS NULL AND p_operation='approve'AND EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a
   JOIN public.tournament_entries e ON e.id=a.entry_id WHERE e.registration_id=ticket.registration_id)THEN
   reason:='satellite_reversal_unsafe_after_play_or_move';
  END IF;
  IF canonical IS NULL AND reason IS NULL AND p_action='apply'THEN
   BEGIN
    IF p_operation='request'THEN
     PERFORM public.satellite_request_redemption_correction_v1(ticket.id,payload->>'reason',p_request_id);
    ELSE
     PERFORM public.satellite_approve_redemption_reversal_v1(ticket.id,(payload->>'correctionRequestId')::uuid,payload->>'reason',p_request_id);
    END IF;
    canonical:=online_tournament_private.correction_parent_proof_v1(p_operation,payload,p_expected_actor_id,p_request_id);
    IF canonical IS NULL THEN RAISE EXCEPTION 'satellite_correction_receipt_unavailable' USING ERRCODE='55000';END IF;
   EXCEPTION WHEN SQLSTATE '23514'OR SQLSTATE '23505'THEN
    IF SQLERRM NOT IN('satellite_correction_requires_redemption','satellite_correction_transfer_missing',
     'satellite_reversal_ticket_not_redeemed','satellite_ticket_already_reversed','satellite_reversal_evidence_not_ready',
     'satellite_reversal_unsafe_after_play_or_move','satellite_reversal_after_floor_arrival')THEN RAISE;END IF;
    reason:=SQLERRM;
   END;
  END IF;
  IF canonical IS NOT NULL OR reason IS NOT NULL THEN
   INSERT INTO online_tournament_private.correction_control_requests_v1(actor_id,request_id,club_id,ticket_id,operation,payload,status,receipt,reason)
   VALUES(p_expected_actor_id,p_request_id,p_expected_club_id,ticket.id,p_operation,payload,
    CASE WHEN reason IS NULL THEN 'confirmed'ELSE 'rejected'END,coalesce(canonical,'{}'::jsonb),reason);
   proof:=online_tournament_private.correction_control_proof_v1(p_operation,payload,p_expected_actor_id,p_expected_club_id,p_request_id);
  END IF;
 END IF;
 PERFORM online_tournament_private.correction_actor_v1(p_expected_actor_id,p_expected_club_id,ticket.id,p_operation='approve');
 RETURN proof;
END $$;

CREATE FUNCTION public.op_satellite_get_correction_queue_v1(p_expected_club_id uuid,p_expected_actor_id uuid,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE is_owner boolean;items jsonb;total bigint;proof jsonb;
BEGIN
 is_owner:=online_tournament_private.correction_actor_v1(p_expected_actor_id,p_expected_club_id,NULL,false);
 IF p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN RAISE EXCEPTION 'satellite_correction_offset_invalid' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(item ORDER BY recorded_at DESC,request_id),'[]'::jsonb),
  (SELECT count(*)FROM public.satellite_redemption_correction_requests c JOIN public.satellite_tickets t ON t.id=c.ticket_id
   WHERE t.club_id=p_expected_club_id AND(is_owner OR c.actor_id=p_expected_actor_id))INTO items,total FROM(
  SELECT c.created_at recorded_at,c.request_id,
   jsonb_build_object('correctionRequestId',c.request_id,'ticketId',t.id,'reason',c.reason,'requestedBy',c.actor_id,
    'requesterName',requester.display_name,'requestedAt',c.created_at,'sourceTournamentId',t.source_tournament_id,
    'sourceName',source.name,'targetTournamentId',t.target_tournament_id,'targetName',target.name,
    'recipientPlayerId',t.redeemed_for_player_id,'recipientName',recipient.display_name,'entryId',e.id,'entryNumber',e.entry_no,
    'entryPriceVnd',x.target_credit_vnd::text,'buyInVnd',x.target_buy_in_vnd::text,
    'feeVnd',(x.target_rake_vnd+x.target_service_fee_vnd)::text,'receivedSeat',EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=e.id),
    'blockedByParticipation',EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=e.id)
     OR EXISTS(SELECT 1 FROM public.tournament_hands h WHERE h.tournament_id=target.id)
     OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id WHERE b.tournament_id=target.id)
     OR e.status IS DISTINCT FROM 'seated'OR e.current_stack IS DISTINCT FROM target.starting_stack
     OR(SELECT count(*)FROM public.seat_assignment_history h WHERE h.entry_id=e.id)<>1,
    'status',CASE WHEN reversal.request_id IS NULL THEN 'held'ELSE 'reversed'END,
    'reversalRequestId',reversal.request_id)AS item
  FROM public.satellite_redemption_correction_requests c
  JOIN public.satellite_tickets t ON t.id=c.ticket_id
  JOIN public.satellite_ticket_value_transfers x ON x.id=c.transfer_id AND x.ticket_id=t.id
  JOIN public.tournaments source ON source.id=t.source_tournament_id
  JOIN public.tournaments target ON target.id=t.target_tournament_id
  LEFT JOIN public.tournament_entries e ON e.registration_id=t.registration_id
  LEFT JOIN public.profiles recipient ON recipient.user_id=t.redeemed_for_player_id
  LEFT JOIN public.profiles requester ON requester.user_id=c.actor_id
  LEFT JOIN public.satellite_redemption_reversals reversal ON reversal.ticket_id=t.id
  WHERE t.club_id=p_expected_club_id AND(is_owner OR c.actor_id=p_expected_actor_id)
  ORDER BY c.created_at DESC,c.request_id LIMIT 25 OFFSET p_offset
 )page;
 IF online_tournament_private.correction_actor_v1(p_expected_actor_id,p_expected_club_id,NULL,false)IS DISTINCT FROM is_owner THEN
  RAISE EXCEPTION 'satellite_correction_actor_changed' USING ERRCODE='42501';END IF;
 proof:=jsonb_build_object('version',1,'actorId',p_expected_actor_id,'clubId',p_expected_club_id,'canApprove',is_owner,
  'offset',p_offset,'total',total::text,'items',items);
 RETURN proof;
END $$;

REVOKE ALL ON FUNCTION online_tournament_private.correction_actor_v1(uuid,uuid,uuid,boolean),
 online_tournament_private.correction_payload_v1(text,jsonb),online_tournament_private.correction_parent_proof_v1(text,jsonb,uuid,uuid),
 online_tournament_private.correction_control_proof_v1(text,jsonb,uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_satellite_resolve_correction_v1(text,jsonb,uuid,text,uuid,uuid),
 public.op_satellite_get_correction_queue_v1(uuid,uuid,integer)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_satellite_resolve_correction_v1(text,jsonb,uuid,text,uuid,uuid),
 public.op_satellite_get_correction_queue_v1(uuid,uuid,integer)TO authenticated;
COMMIT;
