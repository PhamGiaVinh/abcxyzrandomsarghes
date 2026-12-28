-- Disable VP_STAFF_SHIFTS_ENABLED and revoke execute for rollback. Retain read audit.
BEGIN;
CREATE TABLE public.assistant_shift_reads(
 bot bigint NOT NULL, chat bigint NOT NULL, command bigint NOT NULL,
 binding uuid NOT NULL REFERENCES public.assistant_links(id), club_id uuid NOT NULL,
 dealer_id uuid NOT NULL, assignments uuid[] NOT NULL, read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(bot,chat,command)
);
ALTER TABLE public.assistant_shift_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_shift_reads FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_shifts(p_club uuid,p_bot bigint,p_customer_bot bigint,
 p_chat bigint,p_command bigint,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid; dealer uuid; zone text; today date; items jsonb; ids uuid[];
BEGIN
 IF p_bot IS NULL OR p_bot<=0 OR p_customer_bot IS NULL OR p_customer_bot<=0 OR p_customer_bot=p_bot
 OR p_chat IS NULL OR p_chat<=0 OR p_command IS NULL OR p_command<=0 OR p_sent IS NULL
 OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 THEN RETURN NULL; END IF;
 BEGIN
 SELECT l.id,d.id,z.name INTO STRICT link,dealer,zone
 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 JOIN public.dealers d ON d.club_id=c.id AND d.user_id=l.actor
 JOIN public.club_settings s ON s.club_id=c.id
 JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(s)->>'timezone')
 WHERE c.id=p_club AND c.status='approved' AND l.chat=p_chat AND l.bot=p_customer_bot
 AND l.revoked_at IS NULL AND l.confirmed_at<=to_timestamp(p_sent)
 AND d.deleted_at IS NULL AND d.status='active'
 FOR SHARE OF l,c,d,s;
 EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN NULL;
 END;
 today:=(statement_timestamp() AT TIME ZONE zone)::date;
 WITH ranked AS (
  SELECT r.id,r.work_date,dense_rank() OVER(PARTITION BY r.work_date ORDER BY r.published_at DESC) AS position,
   count(*) OVER(PARTITION BY r.work_date,r.published_at) AS peers
  FROM public.dealer_schedule_runs r WHERE r.club_id=p_club AND r.status='published'
  AND r.published_at IS NOT NULL AND r.published_at<=statement_timestamp()
  AND r.work_date BETWEEN today-1 AND today+6
 ), shifts AS (
  SELECT a.id,a.status,a.scheduled_start_at AS starts,a.scheduled_end_at AS ends,r.peers
  FROM ranked r JOIN public.dealer_shift_assignments a ON a.run_id=r.id AND a.work_date=r.work_date
  WHERE r.position=1 AND a.dealer_id=dealer AND a.club_id=p_club
  AND a.status IN ('published','confirmed','checked_in','closed')
  AND (a.work_date>=today OR (a.scheduled_end_at>statement_timestamp() AND a.status<>'closed'))
 )
 SELECT CASE WHEN bool_or(peers<>1 OR ends<=starts) THEN NULL ELSE
 coalesce(jsonb_agg(jsonb_build_object('start',starts,'end',ends,'state',status) ORDER BY starts,id),'[]') END,
 coalesce(array_agg(id ORDER BY starts,id),'{}') INTO items,ids FROM shifts;
 IF items IS NULL THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_shift_reads(bot,chat,command,binding,club_id,dealer_id,assignments)
 VALUES(p_bot,p_chat,p_command,link,p_club,dealer,ids) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN '{"duplicate":true}'; END IF;
 RETURN jsonb_build_object('club',p_club,'bot',p_bot,'chat',p_chat,'command',p_command,
 'zone',zone,'from',today,'through',today+6,'shifts',items);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_shifts(uuid,bigint,bigint,bigint,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_shifts(uuid,bigint,bigint,bigint,bigint,bigint) TO service_role;
COMMIT;
