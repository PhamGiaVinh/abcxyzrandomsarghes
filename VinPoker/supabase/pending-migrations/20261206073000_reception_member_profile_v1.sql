-- V03 preparation only; requires the pending reception customer/session gate.
-- No production promotion/apply. Recovery revokes these three public RPC grants;
-- retain member records and immutable history. Never replay archived migrations.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public._club_customer_actor_v1(uuid)') IS NULL
  OR to_regprocedure('public.normalize_phone(text)') IS NULL
  OR to_regclass('public.member_profile_change_requests') IS NOT NULL
  OR to_regprocedure('public.get_reception_member_profile_v1(uuid,uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'reception_profile_preflight_mismatch';END IF;
END $$;

CREATE TABLE public.member_profile_change_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL,
 request_id uuid NOT NULL,
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 member_id uuid NOT NULL,
 intent jsonb NOT NULL,
 receipt jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(actor_id,request_id)
);
CREATE INDEX member_profile_history_scope_idx ON public.member_profile_change_requests(club_id,member_id,created_at DESC,id);
ALTER TABLE public.member_profile_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_profile_change_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public._member_profile_history_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 RAISE EXCEPTION 'member_profile_history_immutable' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION public._member_profile_history_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER member_profile_history_immutable BEFORE UPDATE OR DELETE ON public.member_profile_change_requests
 FOR EACH ROW EXECUTE FUNCTION public._member_profile_history_immutable_v1();

CREATE FUNCTION public._reception_member_snapshot_v1(p_member public.club_members) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('member_id',p_member.id,'club_id',p_member.club_id,
  'full_name',p_member.full_name,'phone',p_member.phone,'cccd',p_member.cccd,
  'member_card_id',p_member.member_card_id,'player_user_id',p_member.player_user_id,
  'version',md5(jsonb_build_object('id',p_member.id,'club',p_member.club_id,
   'name',p_member.full_name,'phone',p_member.phone,'phone_canonical',p_member.phone_canonical,'cccd',p_member.cccd,
   'card',p_member.member_card_id,'player',p_member.player_user_id,
   'updated_epoch',extract(epoch FROM p_member.updated_at))::text))
$$;
REVOKE ALL ON FUNCTION public._reception_member_snapshot_v1(public.club_members) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.get_reception_member_profile_v1(p_club_id uuid,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);m public.club_members%ROWTYPE;
BEGIN
 SELECT * INTO m FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reception_member_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._club_customer_actor_v1(p_club_id);
 RETURN public._reception_member_snapshot_v1(m);
END $$;

CREATE FUNCTION public.update_reception_member_profile_v1(
 p_club_id uuid,p_member_id uuid,p_request_id uuid,p_expected_version text,
 p_full_name text,p_phone text,p_cccd text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);
 clean_name text:=btrim(p_full_name);clean_phone text:=nullif(btrim(p_phone),'');
 clean_cccd text:=nullif(regexp_replace(p_cccd,'\s','','g'),'');clean_reason text:=btrim(p_reason);
 payload jsonb;prior public.member_profile_change_requests%ROWTYPE;m public.club_members%ROWTYPE;
 before_snapshot jsonb;after_snapshot jsonb;result jsonb;request_row_id uuid:=gen_random_uuid();
BEGIN
 IF p_member_id IS NULL OR p_request_id IS NULL OR p_expected_version IS NULL OR p_expected_version !~ '^[a-f0-9]{32}$'
  OR clean_name IS NULL OR length(clean_name) NOT BETWEEN 1 AND 200
  OR (clean_phone IS NOT NULL AND (length(clean_phone) NOT BETWEEN 6 AND 20 OR clean_phone !~ '^[0-9+ ().-]+$' OR public.normalize_phone(clean_phone) IS NULL))
  OR (clean_cccd IS NOT NULL AND clean_cccd !~ '^[0-9]{8,15}$')
  OR clean_reason IS NULL OR length(clean_reason) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'reception_profile_invalid' USING ERRCODE='22023';END IF;
 payload:=jsonb_build_object('club_id',p_club_id,'member_id',p_member_id,'expected_version',p_expected_version,
  'full_name',clean_name,'phone',clean_phone,'cccd',clean_cccd,'reason',clean_reason);
 PERFORM pg_advisory_xact_lock(hashtextextended('member-profile:'||actor::text||':'||p_request_id::text,0));
 PERFORM public._club_customer_actor_v1(p_club_id);
 SELECT * INTO prior FROM public.member_profile_change_requests WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.intent IS DISTINCT FROM payload THEN RAISE EXCEPTION 'reception_profile_request_conflict' USING ERRCODE='PT409';END IF;
  RETURN prior.receipt;
 END IF;
 SELECT * INTO m FROM public.club_members WHERE id=p_member_id AND club_id=p_club_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reception_member_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._club_customer_actor_v1(p_club_id);
 before_snapshot:=public._reception_member_snapshot_v1(m);
 IF before_snapshot->>'version' IS DISTINCT FROM p_expected_version
 THEN RAISE EXCEPTION 'reception_profile_stale' USING ERRCODE='PT409';END IF;
 UPDATE public.club_members SET full_name=clean_name,phone=clean_phone,phone_canonical=public.normalize_phone(clean_phone),cccd=clean_cccd,updated_at=clock_timestamp()
 WHERE club_id=p_club_id AND club_members.id=p_member_id RETURNING * INTO m;
 after_snapshot:=public._reception_member_snapshot_v1(m);
 result:=jsonb_build_object('id',request_row_id,'actor_id',actor,'request_id',p_request_id,'club_id',p_club_id,'member_id',p_member_id,
  'before',before_snapshot,'after',after_snapshot,'reason',clean_reason);
 INSERT INTO public.member_profile_change_requests(id,actor_id,request_id,club_id,member_id,intent,receipt)
 VALUES(request_row_id,actor,p_request_id,p_club_id,p_member_id,payload,result);
 RETURN result;
END $$;

CREATE FUNCTION public.get_reception_profile_request_v1(p_club_id uuid,p_member_id uuid,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);result jsonb;
BEGIN
 SELECT r.receipt INTO result FROM public.member_profile_change_requests r WHERE r.actor_id=actor AND r.request_id=p_request_id
  AND r.club_id=p_club_id AND r.member_id=p_member_id;
 PERFORM public._club_customer_actor_v1(p_club_id);RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.get_reception_member_profile_v1(uuid,uuid),
 public.update_reception_member_profile_v1(uuid,uuid,uuid,text,text,text,text,text),
 public.get_reception_profile_request_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_reception_member_profile_v1(uuid,uuid),
 public.update_reception_member_profile_v1(uuid,uuid,uuid,text,text,text,text,text),
 public.get_reception_profile_request_v1(uuid,uuid,uuid) TO authenticated;
COMMIT;
