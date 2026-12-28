-- Rollback: revoke only this private lookup. No Floor privileges for players.
BEGIN;
CREATE FUNCTION public.assistant_ticket(p_club uuid,p_bot bigint,p_chat bigint,p_reference text,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; rid uuid; sent_at timestamptz;
BEGIN
 IF p_reference IS NULL OR p_reference !~ '^(VINREG|REENTRY-)[A-Z0-9]{8}$' OR p_sent IS NULL
 OR p_sent NOT BETWEEN 1 AND 9999999999 THEN RETURN NULL; END IF;
 sent_at:=to_timestamp(p_sent);
 IF sent_at NOT BETWEEN statement_timestamp()-interval '2 minutes' AND statement_timestamp()+interval '5 seconds'
 THEN RETURN NULL; END IF;
 SELECT * INTO link FROM public.assistant_links WHERE club_id=p_club AND bot=p_bot AND chat=p_chat
 AND confirmed_at<=sent_at AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT r.id INTO rid FROM public.tournament_registrations r WHERE r.club_id=p_club
 AND r.player_id=link.actor AND upper(r.reference_code)=p_reference;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN public.assistant_linked_registration(p_club,p_bot,p_chat,link.id,rid);
END $$;
REVOKE ALL ON FUNCTION public.assistant_ticket(uuid,bigint,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_ticket(uuid,bigint,bigint,text,bigint) TO service_role;
COMMIT;
