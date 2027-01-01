-- Explicit one-shot service reminders. No payment, seat or marketing authority.
BEGIN;
CREATE TABLE public.assistant_reminders(
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 registration uuid NOT NULL REFERENCES public.tournament_registrations(id),
 command bigint NOT NULL CHECK(command>0), sent_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 starts_at timestamptz NOT NULL, locale text NOT NULL CHECK(locale IN ('vi','en','zh-CN','ko','ja','th')),
 enabled boolean NOT NULL, state text NOT NULL CHECK(state IN
   ('queued','off','suppressed','claimed','sending','accepted','unknown')),
 attempt uuid UNIQUE, claimed_at timestamptz, authorized_at timestamptz,
 finished_at timestamptz, message_id bigint,
 PRIMARY KEY(binding,command),
 CHECK((state='accepted')=(message_id IS NOT NULL)),CHECK(message_id>0)
);
ALTER TABLE public.assistant_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_reminders FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_reminders_due ON public.assistant_reminders(starts_at) WHERE state='queued';
CREATE INDEX assistant_reminders_latest ON public.assistant_reminders(binding,registration,command DESC);

CREATE FUNCTION public.assistant_reminder_set(p_club uuid,p_bot bigint,p_chat bigint,p_message bigint,
 p_sent bigint,p_reference text,p_locale text,p_enabled boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; rid uuid; starts timestamptz; prior public.assistant_reminders;
BEGIN
 IF p_reference IS NULL OR p_reference !~ '^(VINREG|REENTRY-)[A-Z0-9]{8}$' OR p_message IS NULL OR p_message<=0
 OR p_enabled IS NULL OR p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120
 AND extract(epoch FROM statement_timestamp())+5 THEN RETURN NULL; END IF;
 SELECT l.* INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR UPDATE OF l;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT r.id,t.start_time INTO STRICT rid,starts FROM public.tournament_registrations r
 JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
 WHERE r.club_id=p_club AND r.player_id=link.actor AND upper(r.reference_code)=p_reference
 AND (NOT p_enabled OR (r.status IN ('pending','confirmed') AND t.deleted_at IS NULL
 AND t.status::text IN ('scheduled','upcoming','active') AND t.live_status::text='registering' AND t.start_time>statement_timestamp()
 AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id)))
 FOR SHARE OF r,t;
 SELECT * INTO prior FROM public.assistant_reminders WHERE binding=link.id AND registration=rid
 ORDER BY command DESC LIMIT 1 FOR UPDATE;
 IF FOUND THEN
   IF prior.command>=p_message THEN RETURN 'duplicate'; END IF;
   IF prior.state IN ('sending','accepted','unknown') THEN RETURN NULL; END IF;
   IF prior.state IN ('queued','claimed') THEN
     UPDATE public.assistant_reminders SET state='suppressed',finished_at=clock_timestamp()
     WHERE binding=link.id AND command=prior.command;
   END IF;
 END IF;
 INSERT INTO public.assistant_reminders(binding,registration,command,sent_at,starts_at,locale,enabled,state)
 VALUES(link.id,rid,p_message,to_timestamp(p_sent),starts,p_locale,p_enabled,CASE WHEN p_enabled THEN 'queued' ELSE 'off' END);
 RETURN CASE WHEN p_enabled THEN 'on' ELSE 'off' END;
EXCEPTION WHEN no_data_found OR too_many_rows OR unique_violation THEN RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_reminder_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.assistant_reminders; token uuid:=gen_random_uuid();
BEGIN
 SELECT m.* INTO job FROM public.assistant_reminders m JOIN public.assistant_links l ON l.id=m.binding
 WHERE l.club_id=p_club AND l.bot=p_bot AND m.state='queued'
 AND m.starts_at<=statement_timestamp()+interval '30 minutes'
 ORDER BY m.starts_at,m.created_at,m.binding LIMIT 1 FOR UPDATE OF m SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.assistant_reminders SET state='claimed',attempt=token,claimed_at=clock_timestamp()
 WHERE binding=job.binding AND command=job.command;
 RETURN jsonb_build_object('attempt',token);
END $$;

CREATE FUNCTION public.assistant_reminder_authorize(p_club uuid,p_bot bigint,p_attempt uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.assistant_reminders; link public.assistant_links;
BEGIN
 SELECT l.* INTO link FROM public.assistant_links l JOIN public.assistant_reminders m ON m.binding=l.id
 WHERE m.attempt=p_attempt AND l.club_id=p_club AND l.bot=p_bot FOR SHARE OF l;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO job FROM public.assistant_reminders WHERE binding=link.id AND attempt=p_attempt AND state='claimed' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF link.revoked_at IS NOT NULL OR link.confirmed_at IS NULL OR link.confirmed_at>job.sent_at
 OR job.claimed_at<clock_timestamp()-interval '1 minute' OR job.starts_at<=clock_timestamp()
 OR NOT EXISTS(SELECT FROM public.tournament_registrations r JOIN public.tournaments t
   ON t.id=r.tournament_id AND t.club_id=r.club_id JOIN public.clubs c ON c.id=r.club_id
   WHERE r.id=job.registration AND r.club_id=p_club AND r.player_id=link.actor AND c.status='approved'
   AND r.status IN ('pending','confirmed') AND t.status::text IN ('scheduled','upcoming','active') AND t.live_status::text='registering'
   AND t.deleted_at IS NULL AND t.start_time=job.starts_at
   AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id))
 OR EXISTS(SELECT FROM public.assistant_support_cases c WHERE c.club_id=p_club AND c.bot_id=p_bot
   AND c.chat_id=link.chat AND c.state='assigned') THEN
   UPDATE public.assistant_reminders SET state='suppressed',finished_at=clock_timestamp() WHERE attempt=p_attempt;
   RETURN NULL;
 END IF;
 UPDATE public.assistant_reminders SET state='sending',authorized_at=clock_timestamp() WHERE attempt=p_attempt;
 RETURN jsonb_build_object('chat',link.chat,'locale',job.locale,'start',to_char(job.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI "UTC"'));
END $$;

CREATE FUNCTION public.assistant_reminder_finish(p_club uuid,p_bot bigint,p_attempt uuid,p_state text,p_message bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_state IS NULL OR p_state NOT IN ('accepted','unknown','suppressed')
 OR (p_state='accepted')<>(p_message IS NOT NULL) OR p_message<=0 THEN RETURN false; END IF;
 UPDATE public.assistant_reminders m SET state=p_state,message_id=p_message,finished_at=clock_timestamp()
 FROM public.assistant_links l WHERE m.binding=l.id AND l.club_id=p_club AND l.bot=p_bot AND m.attempt=p_attempt
 AND (m.state='sending' OR (m.state='claimed' AND p_state='suppressed'));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_reminder_set(uuid,bigint,bigint,bigint,bigint,text,text,boolean),
 public.assistant_reminder_claim(uuid,bigint),public.assistant_reminder_authorize(uuid,bigint,uuid),
 public.assistant_reminder_finish(uuid,bigint,uuid,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reminder_set(uuid,bigint,bigint,bigint,bigint,text,text,boolean),
 public.assistant_reminder_claim(uuid,bigint),public.assistant_reminder_authorize(uuid,bigint,uuid),
 public.assistant_reminder_finish(uuid,bigint,uuid,text,bigint) TO service_role;
COMMIT;
