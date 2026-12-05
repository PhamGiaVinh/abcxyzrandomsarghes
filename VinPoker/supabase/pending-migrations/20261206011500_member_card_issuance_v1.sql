-- V03 SOURCE PREPARATION ONLY: not promoted/applied remotely.
-- A durable print request is not proof that paper was printed or handed over.
-- Never replay the archived card_reissue_log migration for this contract.
-- Requires existing club_members, clubs, is_club_cashier, has_role and Auth sessions.
-- Promotion order/catalog/Auth privileges must be qualified before release.
BEGIN;
CREATE TABLE public.member_card_issuance_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  club_id uuid NOT NULL REFERENCES public.clubs(id),
  member_id uuid NOT NULL,
  intent jsonb NOT NULL,
  receipt jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE(actor_id, request_id)
);
CREATE INDEX member_card_issuance_club_created_idx
  ON public.member_card_issuance_requests(club_id,created_at DESC,id);
ALTER TABLE public.member_card_issuance_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_card_issuance_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public._member_card_issuance_actor_v1(p_club_id uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE
  v_actor uuid:=auth.uid();
  v_claims jsonb:=auth.jwt();
  v_session text:=v_claims->>'session_id';
BEGIN
  IF v_actor IS NULL OR v_claims->>'sub' IS DISTINCT FROM v_actor::text
    OR v_claims->>'role' IS DISTINCT FROM 'authenticated'
    OR coalesce(v_claims->>'is_anonymous','false')<>'false'
    OR v_session IS NULL OR v_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR jsonb_typeof(v_claims->'exp') IS DISTINCT FROM 'number'
  THEN RAISE EXCEPTION 'card_session_invalid' USING ERRCODE='42501'; END IF;
  IF (v_claims->>'exp')::numeric<=extract(epoch FROM clock_timestamp())
    OR NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
      WHERE s.id=v_session::uuid AND s.user_id=v_actor
        AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
        AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE
        AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()))
  THEN RAISE EXCEPTION 'card_session_invalid' USING ERRCODE='42501'; END IF;
  IF p_club_id IS NULL OR NOT (public.is_club_cashier(v_actor,p_club_id)
    OR public.has_role(v_actor,'super_admin'::public.app_role))
  THEN RAISE EXCEPTION 'card_club_forbidden' USING ERRCODE='42501'; END IF;
  RETURN v_actor;
END;
$$;
REVOKE ALL ON FUNCTION public._member_card_issuance_actor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.request_member_card_issuance_v1(
  p_club_id uuid,p_member_id uuid,p_request_id uuid,p_expected_name text,p_expected_card text,
  p_full_name text,p_member_card_id text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  v_actor uuid:=public._member_card_issuance_actor_v1(p_club_id);
  v_payload jsonb;
  v_existing public.member_card_issuance_requests%ROWTYPE;
  v_member public.club_members%ROWTYPE;
  v_id uuid:=gen_random_uuid();
  v_receipt jsonb;
BEGIN
  IF p_member_id IS NULL OR p_request_id IS NULL OR p_expected_card IS NULL
    OR p_full_name IS NULL OR length(btrim(p_full_name)) NOT BETWEEN 1 AND 200
    OR p_member_card_id IS NULL OR length(btrim(p_member_card_id)) NOT BETWEEN 1 AND 128
    OR length(coalesce(p_reason,''))>2000
  THEN RAISE EXCEPTION 'card_intent_invalid' USING ERRCODE='22023'; END IF;
  v_payload:=jsonb_build_object('club_id',p_club_id,'member_id',p_member_id,
    'expected_name',p_expected_name,'expected_card',p_expected_card,
    'full_name',btrim(p_full_name),'member_card_id',btrim(p_member_card_id),'reason',nullif(btrim(p_reason),''));
  -- Consistent order: actor/request intent lock, then exact club/member row.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_request_id::text,0));
  PERFORM public._member_card_issuance_actor_v1(p_club_id);
  SELECT * INTO v_existing FROM public.member_card_issuance_requests
    WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_existing.club_id IS DISTINCT FROM p_club_id OR v_existing.member_id IS DISTINCT FROM p_member_id
    THEN RAISE EXCEPTION 'card_request_scope_conflict' USING ERRCODE='42501'; END IF;
    IF v_existing.receipt->>'state'='cancelled' THEN RETURN v_existing.receipt; END IF;
    IF v_existing.intent IS DISTINCT FROM v_payload
    THEN RAISE EXCEPTION 'card_intent_conflict' USING ERRCODE='PT409'; END IF;
    RETURN v_existing.receipt;
  END IF;
  SELECT * INTO v_member FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'card_member_not_found' USING ERRCODE='P0002'; END IF;
  PERFORM public._member_card_issuance_actor_v1(p_club_id);
  -- Application revision conflict: PT409, never custom40001 (PostgREST retry loop).
  IF v_member.full_name IS DISTINCT FROM p_expected_name OR v_member.member_card_id IS DISTINCT FROM p_expected_card
  THEN RAISE EXCEPTION 'card_member_stale' USING ERRCODE='PT409'; END IF;
  UPDATE public.club_members SET full_name=btrim(p_full_name),member_card_id=btrim(p_member_card_id)
    WHERE id=p_member_id AND club_id=p_club_id RETURNING * INTO v_member;
  v_receipt:=jsonb_build_object('id',v_id,'request_id',p_request_id,'actor_id',v_actor,
    'club_id',p_club_id,'state','print_requested','reissue_code','R-'||v_id::text,
    'reason',nullif(btrim(p_reason),''),'created_at',transaction_timestamp(),
    'member',jsonb_build_object('id',v_member.id,'club_id',v_member.club_id,
      'member_card_id',v_member.member_card_id,'full_name',v_member.full_name,'player_user_id',v_member.player_user_id));
  INSERT INTO public.member_card_issuance_requests(id,actor_id,request_id,club_id,member_id,intent,receipt)
    VALUES(v_id,v_actor,p_request_id,p_club_id,p_member_id,v_payload,v_receipt);
  RETURN v_receipt;
EXCEPTION WHEN unique_violation THEN
  -- The subtransaction rolls back BOTH member edits and the request snapshot.
  RAISE EXCEPTION 'card_number_conflict' USING ERRCODE='PT409';
END;
$$;

-- Terminal cancellation and submission share the SAME intent lock. A null read
-- alone cannot prove that a delayed original request will never commit.
CREATE FUNCTION public.cancel_member_card_issuance_v1(p_club_id uuid,p_member_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  v_actor uuid:=public._member_card_issuance_actor_v1(p_club_id);
  v_existing public.member_card_issuance_requests%ROWTYPE;
  v_id uuid:=gen_random_uuid();
  v_receipt jsonb;
BEGIN
  IF p_member_id IS NULL OR p_request_id IS NULL
  THEN RAISE EXCEPTION 'card_intent_invalid' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||p_request_id::text,0));
  PERFORM public._member_card_issuance_actor_v1(p_club_id);
  SELECT * INTO v_existing FROM public.member_card_issuance_requests
    WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_existing.club_id IS DISTINCT FROM p_club_id OR v_existing.member_id IS DISTINCT FROM p_member_id
    THEN RAISE EXCEPTION 'card_request_scope_conflict' USING ERRCODE='42501'; END IF;
    -- Committed issuance cannot be undone by cancelling a local print dialog.
    RETURN v_existing.receipt;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id)
  THEN RAISE EXCEPTION 'card_member_not_found' USING ERRCODE='P0002'; END IF;
  v_receipt:=jsonb_build_object('id',v_id,'actor_id',v_actor,'club_id',p_club_id,
    'member_id',p_member_id,'request_id',p_request_id,'state','cancelled','created_at',transaction_timestamp());
  INSERT INTO public.member_card_issuance_requests(id,actor_id,request_id,club_id,member_id,intent,receipt)
    VALUES(v_id,v_actor,p_request_id,p_club_id,p_member_id,'{"cancelled":true}'::jsonb,v_receipt);
  RETURN v_receipt;
END;
$$;

CREATE FUNCTION public.get_member_card_issuance_v1(p_club_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_actor uuid:=public._member_card_issuance_actor_v1(p_club_id);v_receipt jsonb;
BEGIN
  SELECT receipt INTO v_receipt FROM public.member_card_issuance_requests
    WHERE actor_id=v_actor AND request_id=p_request_id AND club_id=p_club_id;
  RETURN v_receipt;
END;
$$;
CREATE FUNCTION public.list_member_card_issuances_v1(p_club_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public._member_card_issuance_actor_v1(p_club_id);
  RETURN (SELECT coalesce(jsonb_agg(receipt ORDER BY created_at DESC,id),'[]'::jsonb)
    FROM (SELECT id,created_at,receipt FROM public.member_card_issuance_requests
      WHERE club_id=p_club_id ORDER BY created_at DESC,id LIMIT 50) r);
END;
$$;
REVOKE ALL ON FUNCTION public.request_member_card_issuance_v1(uuid,uuid,uuid,text,text,text,text,text),
  public.get_member_card_issuance_v1(uuid,uuid),public.list_member_card_issuances_v1(uuid),public.cancel_member_card_issuance_v1(uuid,uuid,uuid)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.request_member_card_issuance_v1(uuid,uuid,uuid,text,text,text,text,text),
  public.get_member_card_issuance_v1(uuid,uuid),public.list_member_card_issuances_v1(uuid),public.cancel_member_card_issuance_v1(uuid,uuid,uuid) TO authenticated;
COMMIT;
