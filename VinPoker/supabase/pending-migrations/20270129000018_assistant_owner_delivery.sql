-- Rollback: disable internal bot, revoke RPCs and preserve uncertain receipts.
BEGIN;
CREATE TABLE public.assistant_owner_channels(
 club_id uuid PRIMARY KEY REFERENCES public.assistant_daily_optins(club_id) ON DELETE CASCADE,
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 bot bigint NOT NULL CHECK(bot>0), subscribed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.assistant_owner_deliveries(
 club_id uuid, business_day date, revision integer, binding uuid NOT NULL REFERENCES public.assistant_links(id),
 bot bigint NOT NULL, attempt uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz, message_id bigint,
 state text NOT NULL DEFAULT 'sending' CHECK(state IN ('sending','unknown','accepted')),
 CHECK((state='accepted')=(message_id IS NOT NULL)),
 PRIMARY KEY(club_id,business_day,revision),
 FOREIGN KEY(club_id,business_day,revision) REFERENCES public.assistant_owner_support_days
);
ALTER TABLE public.assistant_owner_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_owner_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_owner_channels,public.assistant_owner_deliveries FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE public.assistant_owner_commands(
 binding uuid REFERENCES public.assistant_links(id),bot bigint,message_id bigint NOT NULL,
 PRIMARY KEY(binding,bot)
);
ALTER TABLE public.assistant_owner_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_owner_commands FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_owner_subscribe(p_club uuid,p_bot bigint,p_chat bigint,p_enabled boolean,p_command bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target uuid;
BEGIN
 SELECT l.id INTO target FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id AND c.owner_id=l.actor
 JOIN public.assistant_daily_optins s ON s.club_id=c.id AND s.owner_id=c.owner_id
 WHERE c.id=p_club AND c.status='approved' AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 AND l.bot<>p_bot AND l.chat=p_chat AND p_chat>0 FOR SHARE OF l,c,s;
 IF NOT FOUND OR p_enabled IS NULL THEN RETURN false; END IF;
 IF p_command IS NULL OR p_command<=0 THEN RETURN false; END IF;
 INSERT INTO public.assistant_owner_commands(binding,bot,message_id) VALUES(target,p_bot,p_command)
 ON CONFLICT(binding,bot) DO UPDATE SET message_id=excluded.message_id
 WHERE public.assistant_owner_commands.message_id<excluded.message_id;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_enabled THEN
 INSERT INTO public.assistant_owner_channels(club_id,binding,bot) VALUES(p_club,target,p_bot)
 ON CONFLICT(club_id) DO UPDATE SET binding=excluded.binding,bot=excluded.bot,subscribed_at=excluded.subscribed_at;
 ELSE
 DELETE FROM public.assistant_owner_channels WHERE club_id=p_club AND binding=target AND bot=p_bot;
 END IF;
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE row_data record; token uuid; r jsonb;
BEGIN
 SELECT d.*,l.chat,l.id AS link_id,c.name INTO row_data
 FROM public.assistant_owner_channels ch JOIN public.clubs c ON c.id=ch.club_id
 JOIN public.assistant_daily_optins s ON s.club_id=c.id AND s.owner_id=c.owner_id
 JOIN public.assistant_links l ON l.id=ch.binding AND l.actor=c.owner_id AND l.club_id=c.id
 JOIN public.assistant_owner_support_days d ON d.club_id=c.id
 JOIN public.club_settings cs ON cs.club_id=c.id
 JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(cs)->>'timezone')
 WHERE c.id=p_club AND ch.bot=p_bot AND c.status='approved' AND l.bot<>p_bot
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL AND l.chat>0
 AND d.business_day=(statement_timestamp() AT TIME ZONE z.name)::date-1
 AND (statement_timestamp() AT TIME ZONE z.name)::time>=time '07:00'
 AND d.report->>'timezone'=z.name
 ORDER BY d.revision DESC LIMIT 1 FOR SHARE OF c,ch,s,l;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_owner_deliveries(club_id,business_day,revision,binding,bot)
 VALUES(p_club,row_data.business_day,row_data.revision,row_data.link_id,p_bot)
 ON CONFLICT DO NOTHING RETURNING attempt INTO token;
 IF token IS NULL THEN RETURN NULL; END IF;
 r:=row_data.report;
 RETURN jsonb_build_object('club',p_club,'name',row_data.name,'bot',p_bot,'chat',row_data.chat,'attempt',token,
 'day',row_data.business_day,'revision',row_data.revision,'opened',r->'opened','closed',r->'closed',
 'waiting',r->'waiting','assigned',r->'assigned','uncertain',r->'uncertainStaff',
 'contacts',jsonb_array_length(r#>'{activity,contacts}'),'answers',jsonb_array_length(r#>'{activity,answers}'),
 'resolved',jsonb_array_length(r#>'{feedback,resolved}'),'unresolved',jsonb_array_length(r#>'{feedback,unresolved}'),
 'csat',r#>'{feedback,csat}');
END $$;

CREATE FUNCTION public.assistant_owner_finish(p_club uuid,p_bot bigint,p_attempt uuid,p_message bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE public.assistant_owner_deliveries SET finished_at=clock_timestamp(),message_id=p_message,
 state=CASE WHEN p_message IS NULL THEN 'unknown' ELSE 'accepted' END
 WHERE attempt=p_attempt AND club_id=p_club AND bot=p_bot AND state='sending'
 AND (p_message IS NULL OR p_message>0);
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint),
 public.assistant_owner_claim(uuid,bigint),public.assistant_owner_finish(uuid,bigint,uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint),
 public.assistant_owner_claim(uuid,bigint),public.assistant_owner_finish(uuid,bigint,uuid,bigint) TO service_role;
COMMIT;
