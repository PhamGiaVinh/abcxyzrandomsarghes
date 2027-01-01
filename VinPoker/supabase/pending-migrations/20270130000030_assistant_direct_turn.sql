-- Coordinate synchronous customer replies with the existing handoff lock.
BEGIN;
CREATE TABLE public.assistant_direct_leases(
 token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 chat_lock bigint NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '2 minutes')
);
ALTER TABLE public.assistant_direct_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_direct_leases FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_direct_peer ON public.assistant_direct_leases(chat_lock,expires_at);
CREATE INDEX assistant_direct_expiry ON public.assistant_direct_leases(expires_at);

CREATE FUNCTION public.assistant_direct_begin(p_club uuid,p_bot bigint,p_chat bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE peer bigint:=hashtextextended(p_club::text||':'||p_bot||':'||p_chat,0); lease uuid;
BEGIN
 IF peer IS NULL OR p_bot<=0 OR p_chat<=0 OR NOT EXISTS(
   SELECT FROM public.clubs WHERE id=p_club AND status='approved') THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(peer);
 IF EXISTS(SELECT FROM public.assistant_support_cases WHERE club_id=p_club AND bot_id=p_bot
   AND chat_id=p_chat AND state='assigned') THEN RETURN NULL; END IF;
 DELETE FROM public.assistant_direct_leases WHERE token IN (
   SELECT token FROM public.assistant_direct_leases WHERE expires_at<=statement_timestamp()
   ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED);
 INSERT INTO public.assistant_direct_leases(chat_lock) VALUES(peer) RETURNING token INTO lease;
 RETURN lease;
END $$;
CREATE FUNCTION public.assistant_direct_end(p_club uuid,p_bot bigint,p_chat bigint,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.assistant_direct_leases WHERE token=p_token
 AND chat_lock=hashtextextended(p_club::text||':'||p_bot||':'||p_chat,0);
 RETURN FOUND;
END $$;
CREATE FUNCTION public.assistant_guard_direct_take() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE peer bigint:=hashtextextended(NEW.club_id::text||':'||NEW.bot_id||':'||NEW.chat_id,0);
BEGIN
 PERFORM pg_advisory_xact_lock(peer);
 IF EXISTS(SELECT FROM public.assistant_direct_leases WHERE chat_lock=peer AND expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'conversation busy' USING ERRCODE='55P03'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assistant_guard_direct_take BEFORE INSERT OR UPDATE OF state ON public.assistant_support_cases
FOR EACH ROW WHEN (NEW.state='assigned') EXECUTE FUNCTION public.assistant_guard_direct_take();
REVOKE ALL ON FUNCTION public.assistant_guard_direct_take(),public.assistant_direct_begin(uuid,bigint,bigint),
 public.assistant_direct_end(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_direct_begin(uuid,bigint,bigint),
 public.assistant_direct_end(uuid,bigint,bigint,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
