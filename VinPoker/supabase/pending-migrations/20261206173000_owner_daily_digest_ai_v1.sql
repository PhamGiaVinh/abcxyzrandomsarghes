-- Additive AI explanation storage. No source snapshot or financial writer changes.
-- CRITICAL: isolated qualification + exact owner-approved production package only.
-- Compensation: revoke the three new public RPCs, retire handler/UI; retain all
-- generation heads, request identities, accepted narratives and audit events.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'digest_ai_reviewed_owner_required'; END IF;
  IF md5(replace(pg_get_functiondef('public.get_latest_owner_daily_digest_artifact(uuid,date)'::regprocedure),chr(13),'')) <> '5e1995a10c502c15b45bc39bcaa93452'
    OR md5(replace(pg_get_functiondef('public.can_read_owner_daily_digest(uuid,uuid)'::regprocedure),chr(13),'')) <> '52d07d16321eb9b3d9331fc12909889d'
    OR (SELECT md5(qual) FROM pg_policies WHERE schemaname='public' AND tablename='owner_daily_digest_reports'
        AND policyname='owner_daily_digest_reports_select_owner') IS DISTINCT FROM '2586ad5c14767247f9869e2692aa48db'
  THEN RAISE EXCEPTION 'digest_ai_source_authority_drift'; END IF;
  IF to_regnamespace('private') IS NULL THEN RAISE EXCEPTION 'digest_ai_private_schema_missing'; END IF;
  IF to_regclass('private.owner_digest_ai_heads_v1') IS NOT NULL
    OR to_regclass('private.owner_digest_ai_requests_v1') IS NOT NULL
    OR to_regclass('private.owner_digest_ai_events_v1') IS NOT NULL
    OR to_regprocedure('public.begin_owner_daily_digest_ai_v1(uuid,text,text,uuid)') IS NOT NULL
    OR to_regprocedure('public.get_owner_daily_digest_ai_v1(uuid,text)') IS NOT NULL
    OR to_regprocedure('public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text)') IS NOT NULL
  THEN RAISE EXCEPTION 'digest_ai_catalog_collision'; END IF;
END;
$guard$;

CREATE TABLE private.owner_digest_ai_heads_v1 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id uuid NOT NULL REFERENCES public.owner_daily_digest_reports(artifact_id) ON DELETE RESTRICT,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  locale text NOT NULL CHECK (locale IN ('vi','en','zh-CN','ko','ja','th')),
  prompt_version text NOT NULL CHECK (prompt_version='owner-digest-ai-policy-v1'),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('running','ready','failed')),
  lease_until timestamptz,
  narrative jsonb,
  provider_receipt jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  UNIQUE (artifact_id,locale,prompt_version),
  CHECK (
    (state='running' AND lease_until IS NOT NULL AND narrative IS NULL AND provider_receipt IS NULL AND error_code IS NULL AND finished_at IS NULL)
    OR (state='ready' AND lease_until IS NULL AND narrative IS NOT NULL AND provider_receipt IS NOT NULL AND error_code IS NULL AND finished_at IS NOT NULL)
    OR (state='failed' AND lease_until IS NULL AND narrative IS NULL AND provider_receipt IS NULL AND error_code IS NOT NULL AND finished_at IS NOT NULL)
  )
);
CREATE TABLE private.owner_digest_ai_requests_v1 (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  artifact_id uuid NOT NULL REFERENCES public.owner_daily_digest_reports(artifact_id) ON DELETE RESTRICT,
  source_sha256 text NOT NULL,
  locale text NOT NULL,
  head_id uuid NOT NULL REFERENCES private.owner_digest_ai_heads_v1(id) ON DELETE RESTRICT,
  attempt_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (actor_id,request_id)
);
CREATE TABLE private.owner_digest_ai_events_v1 (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  head_id uuid NOT NULL REFERENCES private.owner_digest_ai_heads_v1(id) ON DELETE RESTRICT,
  club_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reserved','lease_expired','failed','ready','authority_lost')),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX owner_digest_ai_budget_v1 ON private.owner_digest_ai_events_v1(club_id,created_at DESC) WHERE kind='reserved';
ALTER TABLE private.owner_digest_ai_heads_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.owner_digest_ai_requests_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.owner_digest_ai_events_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.owner_digest_ai_heads_v1,private.owner_digest_ai_requests_v1,private.owner_digest_ai_events_v1 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE private.owner_digest_ai_events_v1_id_seq FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.owner_digest_ai_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME <> 'owner_digest_ai_heads_v1' THEN RAISE EXCEPTION 'digest_ai_immutable_history'; END IF;
  IF TG_OP='DELETE' OR OLD.state='ready' THEN RAISE EXCEPTION 'digest_ai_immutable_history'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER owner_digest_ai_head_immutable_v1 BEFORE UPDATE OR DELETE ON private.owner_digest_ai_heads_v1
  FOR EACH ROW EXECUTE FUNCTION private.owner_digest_ai_immutable_v1();
CREATE TRIGGER owner_digest_ai_request_immutable_v1 BEFORE UPDATE OR DELETE ON private.owner_digest_ai_requests_v1
  FOR EACH ROW EXECUTE FUNCTION private.owner_digest_ai_immutable_v1();
CREATE TRIGGER owner_digest_ai_event_immutable_v1 BEFORE UPDATE OR DELETE ON private.owner_digest_ai_events_v1
  FOR EACH ROW EXECUTE FUNCTION private.owner_digest_ai_immutable_v1();

-- Exact actor semantics of the guarded existing report SELECT policy. The
-- service-only completion path checks the stored human, not its service uid.
CREATE FUNCTION private.owner_digest_ai_actor_allowed_v1(p_actor uuid,p_club uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT p_actor IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.clubs c WHERE c.id=p_club AND (
      c.owner_id=p_actor OR public.has_role(p_actor,'super_admin'::public.app_role)
      OR (public.has_role(p_actor,'club_admin'::public.app_role) AND EXISTS (
        SELECT 1 FROM public.owner_daily_digest_club_admin_scopes s WHERE s.club_id=p_club AND s.user_id=p_actor
      ))
    )
  );
$$;
CREATE FUNCTION private.owner_digest_ai_lock_actor_v1(p_actor uuid,p_club uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- Keep authority stable through this short DB transaction, never inference.
  PERFORM 1 FROM public.clubs c WHERE c.id=p_club FOR SHARE;
  PERFORM 1 FROM public.user_roles r WHERE r.user_id=p_actor ORDER BY r.id FOR SHARE;
  PERFORM 1 FROM public.owner_daily_digest_club_admin_scopes s WHERE s.club_id=p_club AND s.user_id=p_actor FOR SHARE;
  RETURN private.owner_digest_ai_actor_allowed_v1(p_actor,p_club);
END $$;
CREATE FUNCTION private.owner_digest_ai_state_v1(p_head_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('version','owner-digest-ai-state-v1','status',
    CASE WHEN h.state='running' AND h.lease_until<=clock_timestamp() THEN 'retry_required' ELSE h.state END,
    'jobId',h.id,'artifactId',h.artifact_id,'sourceSha256',h.source_sha256,'locale',h.locale,
    'promptVersion',h.prompt_version,'attemptId',h.attempt_id,'leaseUntil',h.lease_until,
    'narrative',h.narrative,'providerReceipt',h.provider_receipt,'errorCode',h.error_code,'finishedAt',h.finished_at)
  FROM private.owner_digest_ai_heads_v1 h WHERE h.id=p_head_id;
$$;

CREATE FUNCTION public.get_owner_daily_digest_ai_v1(p_artifact_id uuid,p_locale text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid(); v_source public.owner_daily_digest_reports%ROWTYPE; v_head private.owner_digest_ai_heads_v1%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR coalesce(auth.role(),'')<>'authenticated' THEN RETURN jsonb_build_object('ok',false,'error','unauthenticated'); END IF;
  IF p_locale IS NULL OR p_locale NOT IN ('vi','en','zh-CN','ko','ja','th') THEN RETURN jsonb_build_object('ok',false,'error','invalid_locale'); END IF;
  SELECT * INTO v_source FROM public.owner_daily_digest_reports WHERE artifact_id=p_artifact_id;
  IF NOT FOUND OR NOT private.owner_digest_ai_actor_allowed_v1(v_actor,v_source.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT * INTO v_head FROM private.owner_digest_ai_heads_v1 WHERE artifact_id=p_artifact_id AND locale=p_locale AND prompt_version='owner-digest-ai-policy-v1';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'version','owner-digest-ai-state-v1','status','absent','artifactId',p_artifact_id,'sourceSha256',v_source.content_sha256,'locale',p_locale,'promptVersion','owner-digest-ai-policy-v1'); END IF;
  IF v_head.club_id IS DISTINCT FROM v_source.club_id OR v_head.source_sha256 IS DISTINCT FROM v_source.content_sha256
  THEN RETURN jsonb_build_object('ok',false,'error','source_changed'); END IF;
  RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_head.id);
END $$;

CREATE FUNCTION public.begin_owner_daily_digest_ai_v1(p_artifact_id uuid,p_source_sha256 text,p_locale text,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE
  v_actor uuid:=auth.uid(); v_source public.owner_daily_digest_reports%ROWTYPE;
  v_head private.owner_digest_ai_heads_v1%ROWTYPE; v_request private.owner_digest_ai_requests_v1%ROWTYPE;
  v_actor_attempts integer; v_club_attempts integer; v_found boolean; v_reserved boolean:=false;
BEGIN
  IF v_actor IS NULL OR coalesce(auth.role(),'')<>'authenticated' THEN RETURN jsonb_build_object('ok',false,'error','unauthenticated'); END IF;
  IF p_request_id IS NULL OR p_source_sha256 IS NULL OR p_source_sha256 !~ '^[0-9a-f]{64}$'
    OR p_locale IS NULL OR p_locale NOT IN ('vi','en','zh-CN','ko','ja','th')
  THEN RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  SELECT * INTO v_source FROM public.owner_daily_digest_reports WHERE artifact_id=p_artifact_id;
  IF NOT FOUND OR NOT private.owner_digest_ai_actor_allowed_v1(v_actor,v_source.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF v_source.content_sha256 IS DISTINCT FROM p_source_sha256 THEN RETURN jsonb_build_object('ok',false,'error','source_changed'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner_digest_ai_request:'||v_actor::text||':'||p_request_id::text,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('owner_digest_ai_budget:'||v_source.club_id::text,0));
  SELECT * INTO v_head FROM private.owner_digest_ai_heads_v1 WHERE artifact_id=p_artifact_id AND locale=p_locale AND prompt_version='owner-digest-ai-policy-v1' FOR UPDATE;
  v_found:=FOUND;
  IF NOT private.owner_digest_ai_lock_actor_v1(v_actor,v_source.club_id) THEN RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  -- Refresh source only after waits, without accepting a new hash/club silently.
  IF NOT EXISTS(SELECT 1 FROM public.owner_daily_digest_reports r WHERE r.artifact_id=p_artifact_id AND r.club_id=v_source.club_id AND r.content_sha256=p_source_sha256)
  THEN RETURN jsonb_build_object('ok',false,'error','source_changed'); END IF;
  SELECT * INTO v_request FROM private.owner_digest_ai_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_request.artifact_id IS DISTINCT FROM p_artifact_id OR v_request.source_sha256 IS DISTINCT FROM p_source_sha256 OR v_request.locale IS DISTINCT FROM p_locale
    THEN RETURN jsonb_build_object('ok',false,'error','idempotency_conflict'); END IF;
    RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_request.head_id);
  END IF;
  IF v_found AND (v_head.club_id IS DISTINCT FROM v_source.club_id OR v_head.source_sha256 IS DISTINCT FROM p_source_sha256)
  THEN RETURN jsonb_build_object('ok',false,'error','source_changed'); END IF;
  IF NOT v_found OR v_head.state='failed' OR (v_head.state='running' AND v_head.lease_until<=clock_timestamp()) THEN
    SELECT count(*) FILTER(WHERE actor_id=v_actor),count(*) INTO v_actor_attempts,v_club_attempts
      FROM private.owner_digest_ai_events_v1 WHERE club_id=v_source.club_id AND kind='reserved' AND created_at>clock_timestamp()-interval '10 minutes';
    IF v_actor_attempts>=5 OR v_club_attempts>=20 THEN RETURN jsonb_build_object('ok',false,'error','rate_limited','retryAfterSeconds',600); END IF;
    IF v_found THEN
      IF v_head.state='running' THEN
        INSERT INTO private.owner_digest_ai_events_v1(head_id,club_id,actor_id,request_id,attempt_id,kind)
        VALUES(v_head.id,v_head.club_id,v_head.actor_id,v_head.request_id,v_head.attempt_id,'lease_expired');
      END IF;
      UPDATE private.owner_digest_ai_heads_v1 SET actor_id=v_actor,request_id=p_request_id,attempt_id=gen_random_uuid(),
        state='running',lease_until=clock_timestamp()+interval '60 seconds',error_code=NULL,finished_at=NULL
        WHERE id=v_head.id RETURNING * INTO v_head;
    ELSE
      INSERT INTO private.owner_digest_ai_heads_v1(artifact_id,club_id,locale,prompt_version,source_sha256,actor_id,request_id,attempt_id,state,lease_until)
      VALUES(p_artifact_id,v_source.club_id,p_locale,'owner-digest-ai-policy-v1',p_source_sha256,v_actor,p_request_id,gen_random_uuid(),'running',clock_timestamp()+interval '60 seconds') RETURNING * INTO v_head;
    END IF;
    INSERT INTO private.owner_digest_ai_events_v1(head_id,club_id,actor_id,request_id,attempt_id,kind)
    VALUES(v_head.id,v_head.club_id,v_actor,p_request_id,v_head.attempt_id,'reserved');
    v_reserved:=true;
  END IF;
  INSERT INTO private.owner_digest_ai_requests_v1(actor_id,request_id,artifact_id,source_sha256,locale,head_id,attempt_id)
  VALUES(v_actor,p_request_id,p_artifact_id,p_source_sha256,p_locale,v_head.id,v_head.attempt_id);
  RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_head.id)
    || CASE WHEN v_reserved THEN jsonb_build_object('status','reserved') ELSE '{}'::jsonb END;
END $$;

CREATE FUNCTION public.finish_owner_daily_digest_ai_v1(p_job_id uuid,p_attempt_id uuid,p_actor_id uuid,
  p_narrative jsonb,p_provider_receipt jsonb,p_error_code text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE v_head private.owner_digest_ai_heads_v1%ROWTYPE; v_source public.owner_daily_digest_reports%ROWTYPE;
BEGIN
  IF coalesce(auth.role(),'')<>'service_role' THEN RETURN jsonb_build_object('ok',false,'error','provider_commit_not_allowed'); END IF;
  SELECT * INTO v_head FROM private.owner_digest_ai_heads_v1 WHERE id=p_job_id FOR UPDATE;
  IF NOT FOUND OR v_head.actor_id IS DISTINCT FROM p_actor_id OR v_head.attempt_id IS DISTINCT FROM p_attempt_id
  THEN RETURN jsonb_build_object('ok',false,'error','stale_attempt'); END IF;
  IF NOT private.owner_digest_ai_lock_actor_v1(p_actor_id,v_head.club_id) THEN
    IF v_head.state='running' THEN
      UPDATE private.owner_digest_ai_heads_v1 SET state='failed',lease_until=NULL,error_code='authority_lost',finished_at=clock_timestamp() WHERE id=v_head.id;
      INSERT INTO private.owner_digest_ai_events_v1(head_id,club_id,actor_id,request_id,attempt_id,kind,error_code)
      VALUES(v_head.id,v_head.club_id,v_head.actor_id,v_head.request_id,v_head.attempt_id,'authority_lost','authority_lost');
    END IF;
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
  END IF;
  SELECT * INTO v_source FROM public.owner_daily_digest_reports WHERE artifact_id=v_head.artifact_id;
  IF NOT FOUND OR v_source.club_id IS DISTINCT FROM v_head.club_id OR v_source.content_sha256 IS DISTINCT FROM v_head.source_sha256
  THEN RETURN jsonb_build_object('ok',false,'error','source_changed'); END IF;
  IF v_head.state='ready' THEN RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_head.id); END IF;
  IF v_head.state<>'running' OR v_head.lease_until<=clock_timestamp() THEN RETURN jsonb_build_object('ok',false,'error','stale_attempt'); END IF;
  IF p_error_code IS NOT NULL THEN
    IF p_error_code NOT IN ('DIGEST_AI_PROVIDER_NOT_CONFIGURED','DIGEST_AI_PROVIDER_CANCELLED','DIGEST_AI_PROVIDER_TIMEOUT',
      'DIGEST_AI_PROVIDER_RATE_LIMITED','DIGEST_AI_PROVIDER_UNAVAILABLE','DIGEST_AI_PROVIDER_RESPONSE_REJECTED','DIGEST_AI_AUTH_LOST')
      OR p_narrative IS NOT NULL OR p_provider_receipt IS NOT NULL
    THEN RETURN jsonb_build_object('ok',false,'error','invalid_provider_result'); END IF;
    UPDATE private.owner_digest_ai_heads_v1 SET state='failed',lease_until=NULL,error_code=p_error_code,finished_at=clock_timestamp() WHERE id=v_head.id;
    INSERT INTO private.owner_digest_ai_events_v1(head_id,club_id,actor_id,request_id,attempt_id,kind,error_code)
    VALUES(v_head.id,v_head.club_id,v_head.actor_id,v_head.request_id,v_head.attempt_id,'failed',p_error_code);
    RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_head.id);
  END IF;
  -- Only the server identity can reach this boundary. The Edge independently
  -- validates tokens/citations against the source before calling this writer.
  IF jsonb_typeof(p_narrative) IS DISTINCT FROM 'object'
    OR p_narrative->>'version' IS DISTINCT FROM 'owner-digest-ai-narrative-v1'
    OR p_narrative->'humanReviewRequired' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_narrative->'observations') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_provider_receipt) IS DISTINCT FROM 'object'
    OR p_provider_receipt->>'provider' IS DISTINCT FROM 'gemini'
    OR p_provider_receipt->>'validation' IS DISTINCT FROM 'accepted'
    OR p_provider_receipt->>'sourceSha256' IS DISTINCT FROM v_head.source_sha256
    OR p_provider_receipt->>'promptVersion' IS DISTINCT FROM v_head.prompt_version
    OR coalesce(p_provider_receipt->>'modelId','') !~ '^[a-z0-9][a-z0-9._-]{2,100}$'
    OR coalesce(p_provider_receipt->>'modelId','') ~* 'latest'
  THEN RETURN jsonb_build_object('ok',false,'error','invalid_provider_result'); END IF;
  IF jsonb_array_length(p_narrative->'observations') NOT BETWEEN 1 AND 6 OR octet_length(p_narrative::text)>12000
  THEN RETURN jsonb_build_object('ok',false,'error','invalid_provider_result'); END IF;
  UPDATE private.owner_digest_ai_heads_v1 SET state='ready',lease_until=NULL,narrative=p_narrative,
    provider_receipt=p_provider_receipt,error_code=NULL,finished_at=clock_timestamp() WHERE id=v_head.id;
  INSERT INTO private.owner_digest_ai_events_v1(head_id,club_id,actor_id,request_id,attempt_id,kind)
  VALUES(v_head.id,v_head.club_id,v_head.actor_id,v_head.request_id,v_head.attempt_id,'ready');
  RETURN jsonb_build_object('ok',true)||private.owner_digest_ai_state_v1(v_head.id);
END $$;

REVOKE ALL ON FUNCTION private.owner_digest_ai_immutable_v1(),private.owner_digest_ai_actor_allowed_v1(uuid,uuid),
  private.owner_digest_ai_lock_actor_v1(uuid,uuid),private.owner_digest_ai_state_v1(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_owner_daily_digest_ai_v1(uuid,text),public.begin_owner_daily_digest_ai_v1(uuid,text,text,uuid),
  public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_owner_daily_digest_ai_v1(uuid,text),public.begin_owner_daily_digest_ai_v1(uuid,text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text) TO service_role;
DO $postcheck$
BEGIN
  IF has_function_privilege('authenticated','public.finish_owner_daily_digest_ai_v1(uuid,uuid,uuid,jsonb,jsonb,text)','EXECUTE')
    OR has_function_privilege('anon','public.get_owner_daily_digest_ai_v1(uuid,text)','EXECUTE')
    OR has_table_privilege('service_role','private.owner_digest_ai_heads_v1','UPDATE')
    OR has_table_privilege('authenticated','private.owner_digest_ai_heads_v1','SELECT')
    OR md5(replace(pg_get_functiondef('public.get_latest_owner_daily_digest_artifact(uuid,date)'::regprocedure),chr(13),'')) <> '5e1995a10c502c15b45bc39bcaa93452'
    OR md5(replace(pg_get_functiondef('public.can_read_owner_daily_digest(uuid,uuid)'::regprocedure),chr(13),'')) <> '52d07d16321eb9b3d9331fc12909889d'
  THEN RAISE EXCEPTION 'digest_ai_metadata_or_source_postcheck'; END IF;
END;
$postcheck$;
COMMIT;
