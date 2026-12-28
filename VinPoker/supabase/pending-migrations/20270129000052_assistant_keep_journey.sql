-- Rollback: revoke the RPC grant, retain decisions and immutable receipt references.
BEGIN;
CREATE TABLE public.assistant_journey_keeps(
 journey uuid PRIMARY KEY REFERENCES public.assistant_journeys(id),
 offer text UNIQUE NOT NULL, decision text UNIQUE NOT NULL,
 prompt_message bigint NOT NULL, prompt_at timestamptz NOT NULL,
 locale text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_journey_keeps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_journey_keeps FROM PUBLIC,anon,authenticated,service_role;

-- The choice concerns the original partial receipt. Never retry, cancel,
-- charge, close an existing staff case or mutate the original outcome here.
CREATE FUNCTION public.assistant_keep_journey(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid,
 p_offer bigint,p_update bigint,p_message bigint,p_sent bigint,p_locale text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE requested text:=p_bot||':'||p_offer; accepted text:=p_bot||':'||p_update; outcome text;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-300 AND extract(epoch FROM statement_timestamp())+5
 OR p_message IS NULL OR p_message<1 OR p_offer IS NULL OR p_offer<0 OR p_update IS NULL OR p_update<0
 OR p_offer=p_update OR p_locale IS NULL OR p_locale NOT IN ('vi','en','zh-CN','ja','ko','th') THEN RETURN false; END IF;
 SELECT CASE WHEN b.journey IS NULL THEN j.result->>'status' ELSE b.result->>'status' END INTO outcome
 FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.clubs c ON c.id=l.club_id LEFT JOIN public.assistant_bundles b ON b.journey=j.id
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.revoked_at IS NULL AND l.confirmed_at<=to_timestamp(p_sent) FOR SHARE OF l,c FOR UPDATE OF j;
 IF outcome IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR EXISTS(
 SELECT FROM public.assistant_service_cancellations WHERE journey=p_journey AND state<>'DECLINED')
 THEN RETURN false; END IF;
 INSERT INTO public.assistant_journey_keeps(journey,offer,decision,prompt_message,prompt_at,locale)
 VALUES(p_journey,requested,accepted,p_message,to_timestamp(p_sent),p_locale) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT FROM public.assistant_journey_keeps WHERE journey=p_journey AND offer=requested
 AND prompt_message=p_message AND prompt_at=to_timestamp(p_sent));
END $$;
REVOKE ALL ON FUNCTION public.assistant_keep_journey(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_keep_journey(uuid,bigint,bigint,uuid,bigint,bigint,bigint,bigint,text) TO service_role;
COMMIT;
