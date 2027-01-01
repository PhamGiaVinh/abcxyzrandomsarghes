-- Install before enabling the matching internal bot. Claim still owns deduplication.
BEGIN;
CREATE FUNCTION public.assistant_owner_authorize(p_club uuid,p_bot bigint,p_attempt uuid,
 p_customer_bot bigint,p_chat bigint,p_day date,p_revision integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(
   SELECT 1 FROM public.assistant_owner_deliveries d
   JOIN public.assistant_owner_channels ch ON ch.club_id=d.club_id AND ch.binding=d.binding AND ch.bot=d.bot
   JOIN public.clubs c ON c.id=d.club_id AND c.status='approved'
   JOIN public.assistant_daily_optins s ON s.club_id=c.id AND s.owner_id=c.owner_id
   JOIN public.assistant_links l ON l.id=d.binding AND l.club_id=c.id AND l.actor=c.owner_id
   JOIN public.assistant_owner_support_days r ON r.club_id=d.club_id AND r.business_day=d.business_day AND r.revision=d.revision
   JOIN public.club_settings cs ON cs.club_id=c.id
   JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(cs)->>'timezone')
   WHERE d.attempt=p_attempt AND d.club_id=p_club AND d.bot=p_bot AND d.state='sending'
   AND d.business_day=p_day AND d.revision=p_revision AND d.finished_at IS NULL AND d.message_id IS NULL
   AND l.bot=p_customer_bot AND l.bot<>p_bot AND l.chat=p_chat AND p_chat>0
   AND l.revoked_at IS NULL AND l.confirmed_at<=d.claimed_at
   AND s.enabled_at<=d.claimed_at AND ch.subscribed_at<=d.claimed_at
   AND r.report->>'timezone'=z.name AND p_day=(statement_timestamp() AT TIME ZONE z.name)::date-1
   AND (statement_timestamp() AT TIME ZONE z.name)::time>=time '07:00'
   AND NOT EXISTS(SELECT FROM public.assistant_owner_support_days newer
     WHERE newer.club_id=d.club_id AND newer.business_day=d.business_day AND newer.revision>d.revision)
 );
$$;
REVOKE ALL ON FUNCTION public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
