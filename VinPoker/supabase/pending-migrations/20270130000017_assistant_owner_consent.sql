-- Stop the internal bot before changing the PostgREST subscription contract.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_subscribe(p_club uuid,p_bot bigint,p_chat bigint,
 p_enabled boolean,p_command bigint,p_customer_bot bigint,p_sent bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sent_at timestamptz;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN 1 AND 9999999999
 OR p_bot IS NULL OR p_bot<=0 OR p_customer_bot IS NULL OR p_customer_bot<=0
 OR p_customer_bot=p_bot OR p_enabled IS NULL THEN RETURN false; END IF;
 sent_at:=to_timestamp(p_sent);
 -- Allow delayed opt-outs on the same binding. Never revive a stale opt-in.
 IF sent_at>statement_timestamp()+interval '5 seconds'
 OR (p_enabled AND sent_at<statement_timestamp()-interval '2 minutes') THEN RETURN false; END IF;
 PERFORM 1 FROM public.assistant_links l
 JOIN public.clubs c ON c.id=l.club_id AND c.owner_id=l.actor
 JOIN public.assistant_daily_optins s ON s.club_id=c.id AND s.owner_id=c.owner_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_customer_bot AND l.chat=p_chat
 AND l.confirmed_at<=sent_at AND l.revoked_at IS NULL AND (NOT p_enabled OR s.enabled_at<=sent_at)
 FOR SHARE OF l,c,s;
 IF NOT FOUND THEN RETURN false; END IF;
 -- The locked binding cannot be replaced before the original monotone command check.
 RETURN public.assistant_owner_subscribe(p_club,p_bot,p_chat,p_enabled,p_command);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint)
 TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
