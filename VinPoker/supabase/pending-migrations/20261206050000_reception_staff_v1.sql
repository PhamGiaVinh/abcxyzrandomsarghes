-- CRITICAL unpromoted reception role preparation. Never assign cashier to
-- implement reception. Requires exact pending card and handoff contracts.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres'
  OR to_regclass('public.club_reception_staff') IS NOT NULL
  OR to_regclass('public.club_reception_staff_requests') IS NOT NULL
  OR to_regprocedure('public._customer_session_actor_v1()') IS NOT NULL
  OR to_regprocedure('public._club_customer_actor_v1(uuid)') IS NOT NULL
  OR (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=to_regprocedure('public._member_card_issuance_actor_v1(uuid)')) IS DISTINCT FROM '2669112be4124286e0e5afb4db93a0ae'
  OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=to_regprocedure('public._member_card_issuance_actor_v1(uuid)')) IS DISTINCT FROM 'postgres'
  OR (SELECT prosecdef FROM pg_proc WHERE oid=to_regprocedure('public._member_card_issuance_actor_v1(uuid)')) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'reception_catalog_predecessor_mismatch';END IF;
END $$;
CREATE TABLE public.club_reception_staff (
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 user_id uuid NOT NULL REFERENCES auth.users(id),
 enabled boolean NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(club_id,user_id)
);
CREATE INDEX club_reception_staff_user_idx ON public.club_reception_staff(user_id,club_id) WHERE enabled;
CREATE TABLE public.club_reception_staff_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid NOT NULL,
 request_id uuid NOT NULL,club_id uuid NOT NULL, user_id uuid NOT NULL,
 intent jsonb NOT NULL,receipt jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 UNIQUE(actor_id,request_id)
);
ALTER TABLE public.club_reception_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_reception_staff_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_reception_staff,public.club_reception_staff_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public._customer_session_actor_v1() RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=auth.uid();claims jsonb:=auth.jwt();session_id text:=claims->>'session_id';
BEGIN
 IF actor IS NULL OR claims->>'sub' IS DISTINCT FROM actor::text
  OR claims->>'role' IS DISTINCT FROM 'authenticated'
  OR coalesce(claims->>'is_anonymous','false')<>'false'
  OR session_id IS NULL OR session_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  OR jsonb_typeof(claims->'exp') IS DISTINCT FROM 'number'
 THEN RAISE EXCEPTION 'customer_session_invalid' USING ERRCODE='42501';END IF;
 IF (claims->>'exp')::numeric<=extract(epoch FROM clock_timestamp())
  OR NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
   WHERE s.id=session_id::uuid AND s.user_id=actor
    AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
    AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE
    AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()))
 THEN RAISE EXCEPTION 'customer_session_invalid' USING ERRCODE='42501';END IF;
 RETURN actor;
END $$;
CREATE FUNCTION public._club_customer_actor_v1(p_club_id uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();
BEGIN
 IF p_club_id IS NULL OR NOT (public.is_club_cashier(actor,p_club_id) IS TRUE
  OR public.has_role(actor,'super_admin'::public.app_role) IS TRUE
  OR EXISTS(SELECT 1 FROM public.club_reception_staff s WHERE s.club_id=p_club_id AND s.user_id=actor AND s.enabled))
 THEN RAISE EXCEPTION 'customer_club_forbidden' USING ERRCODE='42501';END IF;
 RETURN actor;
END $$;
-- Only the customer/card/handoff helper delegates to the additional role.
-- cashier_club_ids, is_club_cashier and all money/payroll writers stay untouched.
CREATE OR REPLACE FUNCTION public._member_card_issuance_actor_v1(p_club_id uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN RETURN public._club_customer_actor_v1(p_club_id);END $$;
REVOKE ALL ON FUNCTION public._customer_session_actor_v1(),public._club_customer_actor_v1(uuid),public._member_card_issuance_actor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public._reception_owner_actor_v1(p_club_id uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();
BEGIN
 IF p_club_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id
  AND (c.owner_id IS NOT DISTINCT FROM actor OR public.has_role(actor,'super_admin'::public.app_role) IS TRUE))
 THEN RAISE EXCEPTION 'reception_owner_required' USING ERRCODE='42501';END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION public._reception_owner_actor_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.set_club_reception_staff_v1(p_club_id uuid,p_user_id uuid,p_request_id uuid,p_enabled boolean,p_expected_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();intent jsonb;
 prior public.club_reception_staff_requests%ROWTYPE;membership public.club_reception_staff%ROWTYPE;receipt jsonb;id uuid:=gen_random_uuid();
BEGIN
 IF p_club_id IS NULL OR p_user_id IS NULL OR p_request_id IS NULL OR p_enabled IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0
 THEN RAISE EXCEPTION 'reception_assignment_invalid' USING ERRCODE='22023';END IF;
 intent:=jsonb_build_object('club_id',p_club_id,'user_id',p_user_id,'enabled',p_enabled,'expected_revision',p_expected_revision);
 PERFORM pg_advisory_xact_lock(hashtextextended('reception-role:'||actor::text||':'||p_request_id::text,0));
 PERFORM public._customer_session_actor_v1();
 PERFORM 1 FROM public.clubs c WHERE c.id=p_club_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reception_club_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._reception_owner_actor_v1(p_club_id);
 SELECT * INTO prior FROM public.club_reception_staff_requests r WHERE r.actor_id=actor AND r.request_id=p_request_id;
 IF FOUND THEN
  IF prior.intent IS DISTINCT FROM intent THEN RAISE EXCEPTION 'reception_request_conflict' USING ERRCODE='PT409';END IF;
  RETURN prior.receipt;
 END IF;
 -- The second lock serializes first-time membership creation across admins.
 PERFORM pg_advisory_xact_lock(hashtextextended('reception-membership:'||p_club_id::text||':'||p_user_id::text,0));
 SELECT * INTO membership FROM public.club_reception_staff s WHERE s.club_id=p_club_id AND s.user_id=p_user_id FOR UPDATE;
 PERFORM public._reception_owner_actor_v1(p_club_id);
 IF coalesce(membership.revision,0)<>p_expected_revision
 THEN RAISE EXCEPTION 'reception_membership_stale' USING ERRCODE='PT409';END IF;
 PERFORM 1 FROM auth.users u WHERE u.id=p_user_id AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reception_account_not_found' USING ERRCODE='PT404';END IF;
 PERFORM public._reception_owner_actor_v1(p_club_id);
 INSERT INTO public.club_reception_staff(club_id,user_id,enabled,updated_by)
 VALUES(p_club_id,p_user_id,p_enabled,actor)
 ON CONFLICT(club_id,user_id) DO UPDATE SET enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=clock_timestamp(),revision=public.club_reception_staff.revision+1
 RETURNING * INTO membership;
 receipt:=to_jsonb(membership)||jsonb_build_object('id',id,'request_id',p_request_id,'actor_id',actor);
 INSERT INTO public.club_reception_staff_requests(id,actor_id,request_id,club_id,user_id,intent,receipt)
 VALUES(id,actor,p_request_id,p_club_id,p_user_id,intent,receipt);
 RETURN receipt;
END $$;
CREATE FUNCTION public.get_reception_staff_request_v1(p_club_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._reception_owner_actor_v1(p_club_id);result jsonb;
BEGIN
 SELECT r.receipt INTO result FROM public.club_reception_staff_requests r WHERE r.actor_id=actor AND r.request_id=p_request_id AND r.club_id=p_club_id;
 PERFORM public._reception_owner_actor_v1(p_club_id);RETURN result;
END $$;
CREATE FUNCTION public.list_club_reception_staff_v1(p_club_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._reception_owner_actor_v1(p_club_id);result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(jsonb_build_object('club_id',s.club_id,'user_id',s.user_id,'enabled',s.enabled,
  'revision',s.revision,'updated_at',s.updated_at,'display_name',p.display_name,'avatar_url',p.avatar_url) ORDER BY s.user_id),'[]'::jsonb)
 INTO result FROM public.club_reception_staff s LEFT JOIN public.profiles p ON p.user_id=s.user_id WHERE s.club_id=p_club_id;
 PERFORM public._reception_owner_actor_v1(p_club_id);RETURN result;
END $$;
CREATE FUNCTION public.reception_club_scope_v1() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();result jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(jsonb_build_object('club_id',c.id,'club_name',c.name,'can_manage_staff',
  c.owner_id IS NOT DISTINCT FROM actor OR public.has_role(actor,'super_admin'::public.app_role) IS TRUE) ORDER BY c.id),'[]'::jsonb)
 INTO result FROM public.clubs c WHERE c.owner_id IS NOT DISTINCT FROM actor OR public.has_role(actor,'super_admin'::public.app_role) IS TRUE
  OR EXISTS(SELECT 1 FROM public.club_reception_staff s WHERE s.club_id=c.id AND s.user_id=actor AND s.enabled);
 PERFORM public._customer_session_actor_v1();RETURN result;
END $$;
CREATE FUNCTION public.lookup_reception_members_v1(p_club_id uuid,p_term text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=public._club_customer_actor_v1(p_club_id);pattern text;result jsonb;more boolean;
BEGIN
 IF p_term IS NULL OR length(btrim(p_term)) NOT BETWEEN 2 AND 128
 THEN RAISE EXCEPTION 'reception_search_invalid' USING ERRCODE='22023';END IF;
 pattern:='%'||replace(replace(replace(btrim(p_term),'\','\\'),'%','\%'),'_','\_')||'%';
 WITH hits AS MATERIALIZED (
  SELECT m.id,m.club_id,m.member_card_id,coalesce(m.full_name,p.display_name,'') AS full_name,
   m.phone,m.cccd,m.player_user_id,p.avatar_url
  FROM public.club_members m LEFT JOIN public.profiles p ON p.user_id=m.player_user_id
  WHERE m.club_id=p_club_id AND (m.member_card_id ILIKE pattern ESCAPE '\' OR m.full_name ILIKE pattern ESCAPE '\'
   OR m.phone ILIKE pattern ESCAPE '\' OR m.cccd ILIKE pattern ESCAPE '\')
  ORDER BY coalesce(m.full_name,p.display_name,''),m.id LIMIT 31
 ), shown AS (SELECT * FROM hits ORDER BY full_name,id LIMIT 30)
 SELECT coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY full_name,id) FROM shown s),'[]'::jsonb),(SELECT count(*)>30 FROM hits) INTO result,more;
 PERFORM public._club_customer_actor_v1(p_club_id);
 RETURN jsonb_build_object('club_id',p_club_id,'hits',result,'has_more',more);
END $$;
REVOKE ALL ON FUNCTION public.set_club_reception_staff_v1(uuid,uuid,uuid,boolean,integer),public.get_reception_staff_request_v1(uuid,uuid),public.list_club_reception_staff_v1(uuid),public.reception_club_scope_v1(),public.lookup_reception_members_v1(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_club_reception_staff_v1(uuid,uuid,uuid,boolean,integer),public.get_reception_staff_request_v1(uuid,uuid),public.list_club_reception_staff_v1(uuid),public.reception_club_scope_v1(),public.lookup_reception_members_v1(uuid,text) TO authenticated;
COMMIT;
