-- Rollback: disable link consumers, revoke all six RPCs and retain history.
BEGIN;
CREATE TABLE public.assistant_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 actor uuid NOT NULL REFERENCES auth.users(id),
 challenge bytea UNIQUE, proof bytea UNIQUE,
 bot bigint CHECK(bot>0), chat bigint CHECK(chat>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 confirmed_at timestamptz, revoked_at timestamptz
);
ALTER TABLE public.assistant_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_links FROM PUBLIC,anon,authenticated,service_role;
CREATE UNIQUE INDEX assistant_link_user ON public.assistant_links(club_id,actor)
 WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX assistant_link_peer ON public.assistant_links(club_id,bot,chat)
 WHERE revoked_at IS NULL AND confirmed_at IS NOT NULL;

CREATE FUNCTION public.assistant_link_start(p_club uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); token uuid:=gen_random_uuid();
BEGIN
 IF u IS NULL OR NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||u::text,0));
 IF EXISTS(SELECT FROM public.assistant_links WHERE club_id=p_club AND actor=u
 AND revoked_at IS NULL AND confirmed_at IS NOT NULL) THEN RETURN NULL; END IF;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp(),challenge=NULL,proof=NULL
 WHERE club_id=p_club AND actor=u AND revoked_at IS NULL AND confirmed_at IS NULL;
 INSERT INTO public.assistant_links(club_id,actor,challenge) VALUES(p_club,u,sha256(uuid_send(token)));
 RETURN token;
END $$;

-- Only the verified private-chat adapter can supply peer and bot IDs.
CREATE FUNCTION public.assistant_pair(p_club uuid,p_bot bigint,p_chat bigint,p_token uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE code uuid:=gen_random_uuid();
BEGIN
 IF p_bot IS NULL OR p_chat IS NULL OR p_bot<=0 OR p_chat<=0 THEN RETURN NULL; END IF;
 UPDATE public.assistant_links SET challenge=NULL,proof=sha256(uuid_send(code)),bot=p_bot,chat=p_chat
 WHERE club_id=p_club AND challenge=sha256(uuid_send(p_token)) AND revoked_at IS NULL
 AND created_at>clock_timestamp()-interval '5 minutes';
 IF FOUND THEN RETURN code; END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_link_confirm(p_club uuid,p_code uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE binding uuid;
BEGIN
 UPDATE public.assistant_links SET confirmed_at=clock_timestamp(),proof=NULL
 WHERE actor=auth.uid() AND club_id=p_club AND proof=sha256(uuid_send(p_code))
 AND revoked_at IS NULL AND confirmed_at IS NULL AND created_at>clock_timestamp()-interval '5 minutes'
 AND EXISTS(SELECT FROM public.clubs WHERE id=p_club AND status='approved')
 RETURNING id INTO binding;
 RETURN binding;
EXCEPTION WHEN unique_violation THEN RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_unlink(p_club uuid,p_binding uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE public.assistant_links SET revoked_at=clock_timestamp(),challenge=NULL,proof=NULL
 WHERE actor=auth.uid() AND club_id=p_club AND id=p_binding AND revoked_at IS NULL;
 RETURN FOUND;
END $$;

-- Call inside the executing transaction. Do not cache authorization between RPCs.
CREATE FUNCTION public.assistant_link_actor(p_club uuid,p_bot bigint,p_chat bigint,p_binding uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT l.actor FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat AND l.id=p_binding
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL AND c.status='approved'
 FOR SHARE OF l,c
$$;
REVOKE ALL ON FUNCTION public.assistant_link_start(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_link_start(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.assistant_pair(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_pair(uuid,bigint,bigint,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.assistant_link_confirm(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_link_confirm(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.assistant_unlink(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_unlink(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.assistant_link_actor(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_link_actor(uuid,bigint,bigint,uuid) TO service_role;
CREATE FUNCTION public.assistant_my_link(p_club uuid) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT id FROM public.assistant_links WHERE club_id=p_club AND actor=auth.uid()
 AND revoked_at IS NULL AND confirmed_at IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_my_link(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_my_link(uuid) TO authenticated;
COMMIT;
