-- Isolated TEST WIP: expected-actor claim and strict current-lease renewal.
-- Never use explicit claim as an automatic heartbeat. No production activation.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
 FOR target IN SELECT * FROM(VALUES
  ('public.op_tournament_claim_runner_v1(uuid,uuid,bigint,bigint,bigint,text,uuid)','6e350cd6b061d627f730ec6d862505df'),
  ('online_tournament_private.lock_table_scope_v1(uuid,uuid)','08a78c553aec4c70b09f021f63a1d05d'),
  ('online_tournament_private.assert_runner_v1(uuid,uuid,uuid,bigint,bigint,bigint)','f98941cc5e81f63ed668dc3ce8f52d7a'),
  ('online_tournament_private.freeze_v1()','46fdba7a80785fc1ade6d7f4b02497a0')
 )p(signature,digest)LOOP
  IF to_regprocedure(target.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature)))IS DISTINCT FROM target.digest THEN
   RAISE EXCEPTION 'tournament_strict_runner_parent_drift: %',target.signature;END IF;
 END LOOP;
END $parents$;

CREATE FUNCTION public.op_tournament_claim_runner_v2(p_table_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_expected_lease_epoch bigint,p_takeover_reason text,p_request_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid()IS NULL OR auth.uid()IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_runner_actor_changed' USING ERRCODE='42501';END IF;
 BEGIN
  result:=public.op_tournament_claim_runner_v1(p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_expected_lease_epoch,p_takeover_reason,p_request_id);
 EXCEPTION WHEN SQLSTATE '40001' THEN
  IF SQLERRM IN('tournament_runtime_runner_epoch_stale','tournament_runtime_lease_epoch_stale','tournament_runtime_lease_expired')THEN
   RAISE EXCEPTION '%',SQLERRM USING ERRCODE='PT409';END IF;
  RAISE;
 END;
 -- Serialize exact PostgreSQL bigint values before a JavaScript JSON parser sees them.
 RETURN result||jsonb_build_object('runtimeEpoch',result->>'runtimeEpoch','tableEpoch',result->>'tableEpoch',
  'leaseEpoch',result->>'leaseEpoch','currentLeaseEpoch',result->>'currentLeaseEpoch');
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_claim_runner_v2(uuid,uuid,bigint,bigint,bigint,text,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_claim_runner_v2(uuid,uuid,bigint,bigint,bigint,text,uuid,uuid)TO authenticated;

CREATE FUNCTION public.op_tournament_renew_runner_v1(p_table_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_lease_epoch bigint,p_request_id uuid,p_expected_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour uuid;runtime online_tournament_private.runtimes_v1%ROWTYPE;
 binding online_tournament_private.table_bindings_v1%ROWTYPE;lease online_tournament_private.runner_leases_v1%ROWTYPE;
 prior online_tournament_private.runner_requests_v1%ROWTYPE;payload jsonb;receipt jsonb;observed timestamptz;current boolean;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor_id THEN
  RAISE EXCEPTION 'tournament_runner_actor_changed' USING ERRCODE='42501';END IF;
 IF p_table_id IS NULL OR p_session_id IS NULL OR p_request_id IS NULL OR p_runtime_epoch IS NULL OR p_runtime_epoch<1
  OR p_table_epoch IS NULL OR p_table_epoch<1 OR p_lease_epoch IS NULL OR p_lease_epoch<1 THEN
  RAISE EXCEPTION 'tournament_runner_renew_intent_invalid' USING ERRCODE='22023';END IF;
 tour:=online_tournament_private.lock_table_scope_v1(actor,p_table_id);
 PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_runner:'||actor::text||':'||p_request_id::text,0));
 payload:=jsonb_build_object('operation','renew','tableId',p_table_id,'sessionId',p_session_id,
  'runtimeEpoch',p_runtime_epoch::text,'tableEpoch',p_table_epoch::text,'leaseEpoch',p_lease_epoch::text);
 SELECT * INTO runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour;
 SELECT * INTO binding FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id;
 SELECT * INTO lease FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=p_table_id FOR UPDATE;
 SELECT * INTO prior FROM online_tournament_private.runner_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.payload IS DISTINCT FROM payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.lock_table_scope_v1(actor,p_table_id);
  current:=coalesce(lease.actor_id=actor AND lease.session_id=p_session_id AND lease.lease_epoch=p_lease_epoch
   AND lease.runtime_epoch=runtime.runtime_epoch AND lease.runtime_epoch=p_runtime_epoch
   AND lease.table_epoch=binding.table_epoch AND lease.table_epoch=p_table_epoch
   AND lease.expires_at>clock_timestamp()AND runtime.phase<>'complete',false);
  RETURN prior.receipt||jsonb_build_object('replayed',true,'current',current,'currentLeaseEpoch',lease.lease_epoch::text,'currentExpiresAt',lease.expires_at);
 END IF;
 IF runtime.phase='complete'THEN RAISE EXCEPTION 'tournament_runner_renew_runtime_complete' USING ERRCODE='PT409';END IF;
 BEGIN
  PERFORM online_tournament_private.assert_runner_v1(actor,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
 EXCEPTION WHEN SQLSTATE '40001' THEN
  IF SQLERRM IN('tournament_runtime_runner_epoch_stale','tournament_runtime_lease_expired')THEN
   RAISE EXCEPTION '%',SQLERRM USING ERRCODE='PT409';END IF;
  RAISE;
 END;
 observed:=clock_timestamp();
 IF lease.expires_at<=observed THEN RAISE EXCEPTION 'tournament_runtime_lease_expired' USING ERRCODE='PT409';END IF;
 -- UPDATE only: expiry, actor/session or epoch mismatch cannot become a new claim.
 UPDATE online_tournament_private.runner_leases_v1 SET expires_at=observed+interval'30 seconds',renewed_at=observed
  WHERE online_table_id=p_table_id;
 receipt:=jsonb_build_object('version',1,'status','runner_renewed','tableId',p_table_id,'tournamentId',tour,'actorId',actor,
  'sessionId',p_session_id,'requestId',p_request_id,'runtimeEpoch',p_runtime_epoch::text,'tableEpoch',p_table_epoch::text,
  'leaseEpoch',p_lease_epoch::text,'expiresAt',observed+interval'30 seconds','replayed',false,'current',true,
  'currentLeaseEpoch',p_lease_epoch::text,'currentExpiresAt',observed+interval'30 seconds');
 INSERT INTO online_tournament_private.runner_requests_v1(actor_id,request_id,online_table_id,payload,receipt)
  VALUES(actor,p_request_id,p_table_id,payload,receipt);
 PERFORM online_tournament_private.lock_table_scope_v1(actor,p_table_id);
 IF clock_timestamp()>=observed+interval'30 seconds' THEN RAISE EXCEPTION 'tournament_runtime_lease_expired' USING ERRCODE='PT409';END IF;
 RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_renew_runner_v1(uuid,uuid,bigint,bigint,bigint,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_renew_runner_v1(uuid,uuid,bigint,bigint,bigint,uuid,uuid)TO authenticated;
COMMIT;
