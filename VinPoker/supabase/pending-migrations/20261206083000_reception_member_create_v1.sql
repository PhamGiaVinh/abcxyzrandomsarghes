-- V03 pending source only. Requires the qualified reception/profile/card contracts.
-- Recovery revokes these two new RPCs; retain created members and both audit trails.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $$ BEGIN
 IF current_user<>'postgres' OR to_regclass('public.member_creation_requests') IS NOT NULL OR EXISTS(
  SELECT 1 FROM (VALUES
   ('public._club_customer_actor_v1(uuid)','4eb14deed2e78793f76bf0fff7c80832',false),
   ('public._reception_member_snapshot_v1(public.club_members)','8a815f4df3e8b127478951634247bc7a',false),
   ('public._member_profile_history_immutable_v1()','a6b562484a0307a9257d7be8726ff96a',false),
   ('public.normalize_phone(text)','87d0a9c9c02769807e19f460880a32a8',false),
   ('public.request_member_card_issuance_v1(uuid,uuid,uuid,text,text,text,text,text)','1fe8db19c5fb73e852e82832aef5d515',true)
  ) expected(signature,body_md5,is_definer)
  LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
  WHERE p.oid IS NULL OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
   OR p.prosecdef IS DISTINCT FROM expected.is_definer
   OR md5(replace(p.prosrc,E'\r\n',E'\n')) IS DISTINCT FROM expected.body_md5
 ) THEN RAISE EXCEPTION 'reception_member_create_dependency_mismatch';END IF;
END $$;
CREATE TABLE public.member_creation_requests(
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
CREATE INDEX member_creation_scope_idx ON public.member_creation_requests(club_id,member_id,created_at DESC,id);
ALTER TABLE public.member_creation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_creation_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER member_creation_history_immutable BEFORE UPDATE OR DELETE ON public.member_creation_requests
 FOR EACH ROW EXECUTE FUNCTION public._member_profile_history_immutable_v1();

CREATE FUNCTION public.create_reception_member_v1(
 p_club_id uuid,p_request_id uuid,p_member_card_id text,p_full_name text,p_phone text,p_cccd text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_actor uuid:=public._club_customer_actor_v1(p_club_id);
 v_card_code text:=btrim(p_member_card_id);v_name text:=btrim(p_full_name);
 v_phone text:=nullif(btrim(p_phone),'');v_cccd text:=nullif(regexp_replace(p_cccd,'\s','','g'),'');v_reason text:=btrim(p_reason);
 v_phone_canonical text;v_payload jsonb;v_existing public.member_creation_requests%ROWTYPE;
 v_member public.club_members%ROWTYPE;v_member_id uuid:=gen_random_uuid();v_id uuid:=gen_random_uuid();v_card jsonb;v_receipt jsonb;
BEGIN
 v_phone_canonical:=public.normalize_phone(v_phone);
 IF p_request_id IS NULL OR v_card_code IS NULL OR length(v_card_code) NOT BETWEEN 1 AND 128
  OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 200
  OR (v_phone IS NOT NULL AND (length(v_phone) NOT BETWEEN 6 AND 20 OR v_phone !~ '^[0-9+ ().-]+$' OR v_phone_canonical IS NULL))
  OR (v_cccd IS NOT NULL AND v_cccd !~ '^[0-9]{8,15}$')
  OR v_reason IS NULL OR length(v_reason) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'reception_member_create_invalid' USING ERRCODE='22023';END IF;
 v_payload:=jsonb_build_object('club_id',p_club_id,'member_card_id',v_card_code,'full_name',v_name,
  'phone',v_phone,'phone_canonical',v_phone_canonical,'cccd',v_cccd,'reason',v_reason);
 PERFORM pg_advisory_xact_lock(hashtextextended('member-create:'||v_actor::text||':'||p_request_id::text,0));
 PERFORM public._club_customer_actor_v1(p_club_id);
 SELECT * INTO v_existing FROM public.member_creation_requests r WHERE r.actor_id=v_actor AND r.request_id=p_request_id;
 IF FOUND THEN
  IF v_existing.intent IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'reception_member_create_request_conflict' USING ERRCODE='PT409';END IF;
  RETURN v_existing.receipt;
 END IF;
 -- Insert only. Existing card/phone constraints must reject duplicates, never upsert.
 INSERT INTO public.club_members(id,club_id,member_card_id,full_name,phone,phone_canonical,cccd,player_user_id,source)
 VALUES(v_member_id,p_club_id,v_card_code,v_name,v_phone,v_phone_canonical,v_cccd,NULL,'manual');
 -- Reuse the audited save-before-print writer inside this same transaction.
 v_card:=public.request_member_card_issuance_v1(p_club_id,v_member_id,p_request_id,v_name,v_card_code,v_name,v_card_code,v_reason);
 PERFORM public._club_customer_actor_v1(p_club_id);
 IF v_card->>'state' IS DISTINCT FROM 'print_requested' OR v_card->>'actor_id' IS DISTINCT FROM v_actor::text
  OR v_card->>'request_id' IS DISTINCT FROM p_request_id::text OR v_card->>'club_id' IS DISTINCT FROM p_club_id::text
  OR v_card->'member'->>'id' IS DISTINCT FROM v_member_id::text
  OR v_card->'member'->>'member_card_id' IS DISTINCT FROM v_card_code OR v_card->'member'->>'full_name' IS DISTINCT FROM v_name
 THEN RAISE EXCEPTION 'reception_member_card_unconfirmed' USING ERRCODE='PT409';END IF;
 SELECT * INTO STRICT v_member FROM public.club_members m WHERE m.club_id=p_club_id AND m.id=v_member_id;
 v_receipt:=jsonb_build_object('id',v_id,'actor_id',v_actor,'request_id',p_request_id,'club_id',p_club_id,'member_id',v_member_id,
  'state','created_print_requested','profile',public._reception_member_snapshot_v1(v_member),'card_issuance',v_card,'created_at',clock_timestamp());
 INSERT INTO public.member_creation_requests(id,actor_id,request_id,club_id,member_id,intent,receipt)
 VALUES(v_id,v_actor,p_request_id,p_club_id,v_member_id,v_payload,v_receipt);
 RETURN v_receipt;
EXCEPTION WHEN unique_violation THEN
 -- PostgreSQL rolls back the member, print request and creation receipt together.
 RAISE EXCEPTION 'reception_member_exists' USING ERRCODE='PT409';
END $$;

CREATE FUNCTION public.get_reception_member_creation_v1(p_club_id uuid,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_actor uuid:=public._club_customer_actor_v1(p_club_id);v_receipt jsonb;
BEGIN
 SELECT r.receipt INTO v_receipt FROM public.member_creation_requests r WHERE r.actor_id=v_actor AND r.request_id=p_request_id AND r.club_id=p_club_id;
 PERFORM public._club_customer_actor_v1(p_club_id);RETURN v_receipt;
END $$;
REVOKE ALL ON FUNCTION public.create_reception_member_v1(uuid,uuid,text,text,text,text,text),public.get_reception_member_creation_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_reception_member_v1(uuid,uuid,text,text,text,text,text),public.get_reception_member_creation_v1(uuid,uuid) TO authenticated;
COMMIT;
