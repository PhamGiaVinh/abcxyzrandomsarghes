-- Separate opt-in for the AI proposal path. No enabled clubs or timers on installation.
-- Owner publication uses the existing native atomic batch. Normal scheduling is unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF to_regprocedure('public.create_tournament_schedule_batch_v1(jsonb,uuid,uuid)') IS NULL
 OR to_regprocedure('public.is_club_dealer_control(uuid,uuid)') IS NULL
 THEN RAISE EXCEPTION 'native tournament scheduling required'; END IF;
END $$;

CREATE TABLE public.assistant_agenda_clubs(
 club_id uuid PRIMARY KEY REFERENCES public.clubs(id)
);
CREATE TABLE public.assistant_agenda_versions(
 id uuid PRIMARY KEY, club_id uuid NOT NULL REFERENCES public.clubs(id),
 revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, zone text NOT NULL,
 source text NOT NULL DEFAULT 'parse-tournament-schedule', audience text NOT NULL DEFAULT 'club_calendar',
 rows jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at), UNIQUE(club_id,revision)
);
CREATE TABLE public.assistant_agenda_reviews(
 proposal uuid PRIMARY KEY REFERENCES public.assistant_agenda_versions(id),
 reviewer uuid NOT NULL, decision text NOT NULL CHECK(decision IN ('approve','reject')),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.assistant_agenda_publications(
 proposal uuid PRIMARY KEY REFERENCES public.assistant_agenda_reviews(proposal),
 publisher uuid NOT NULL, receipt jsonb NOT NULL, published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_agenda_clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_agenda_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_agenda_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_agenda_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_agenda_clubs,public.assistant_agenda_versions,
 public.assistant_agenda_reviews,public.assistant_agenda_publications FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_agenda_access(p_club uuid,OUT manager uuid,OUT zone text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 SELECT c.owner_id,z.name INTO manager,zone FROM public.clubs c
 JOIN public.assistant_agenda_clubs a ON a.club_id=c.id
 JOIN public.club_settings s ON s.club_id=c.id
 JOIN pg_catalog.pg_timezone_names z ON z.name=s.timezone
 WHERE c.id=p_club AND c.status='approved' AND auth.uid() IS NOT NULL
 AND public.is_club_dealer_control(auth.uid(),c.id)
 FOR SHARE OF c,s,a;
 IF NOT FOUND THEN RAISE EXCEPTION 'agenda unavailable' USING ERRCODE='42501'; END IF;
 IF manager IS DISTINCT FROM auth.uid() THEN
   PERFORM 1 FROM public.club_dealer_controls WHERE club_id=p_club AND user_id=auth.uid() FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'agenda unavailable' USING ERRCODE='42501'; END IF;
 END IF;
END $$;

CREATE FUNCTION public.assistant_agenda_result(v public.assistant_agenda_versions)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT to_jsonb(v)||jsonb_build_object('decision',r.decision,'reviewer',r.reviewer,'reviewed_at',r.reviewed_at,
   'receipt',p.receipt,'published_at',p.published_at,'expired',v.expires_at<=clock_timestamp())
 FROM (SELECT v.id AS id) t LEFT JOIN public.assistant_agenda_reviews r ON r.proposal=t.id
 LEFT JOIN public.assistant_agenda_publications p ON p.proposal=t.id
$$;

CREATE FUNCTION public.assistant_tour_agenda(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE manager uuid; zone_name text; v public.assistant_agenda_versions;
BEGIN
 SELECT a.manager,a.zone INTO manager,zone_name FROM public.assistant_agenda_access(p_club) a;
 SELECT * INTO v FROM public.assistant_agenda_versions WHERE club_id=p_club ORDER BY revision DESC LIMIT 1;
 RETURN (CASE WHEN FOUND THEN public.assistant_agenda_result(v)
   ELSE jsonb_build_object('club_id',p_club,'revision',0,'zone',zone_name) END)
   ||jsonb_build_object('owner',manager=auth.uid(),'viewer',auth.uid());
END $$;

CREATE FUNCTION public.assistant_propose_agenda(p_club uuid,p_expected integer,p_id uuid,p_rows jsonb,p_expires timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE manager uuid; zone_name text; prior public.assistant_agenda_versions; latest integer; item jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-agenda:'||p_club::text,0));
 SELECT a.manager,a.zone INTO manager,zone_name FROM public.assistant_agenda_access(p_club) a;
 IF manager=auth.uid() THEN RAISE EXCEPTION 'staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO prior FROM public.assistant_agenda_versions WHERE id=p_id;
 IF FOUND THEN
   IF prior.club_id IS DISTINCT FROM p_club OR prior.actor IS DISTINCT FROM auth.uid()
    OR prior.revision IS DISTINCT FROM p_expected+1 OR prior.rows IS DISTINCT FROM p_rows
    OR prior.expires_at IS DISTINCT FROM p_expires THEN RAISE EXCEPTION 'request conflict'; END IF;
   RETURN public.assistant_agenda_result(prior);
 END IF;
 SELECT coalesce(max(revision),0) INTO latest FROM public.assistant_agenda_versions WHERE club_id=p_club;
 IF latest IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'refresh agenda' USING ERRCODE='40001'; END IF;
 IF p_id IS NULL OR p_expires IS NULL OR NOT isfinite(p_expires) OR p_expires<=clock_timestamp()
 OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid agenda'; END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid agenda'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
   IF jsonb_typeof(item)<>'object' THEN RAISE EXCEPTION 'invalid agenda'; END IF;
   IF item->>'club_id' IS DISTINCT FROM p_club::text OR EXISTS(SELECT FROM jsonb_object_keys(item) k
     WHERE k NOT IN ('club_id','name','start_time','buy_in','starting_stack','game_type','location'))
    OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR nullif(btrim(item->>'name'),'') IS NULL
    OR coalesce(item->>'game_type','') NOT IN ('nlh','plo','mixed')
    OR (item ? 'location' AND jsonb_typeof(item->'location') NOT IN ('string','null'))
    OR jsonb_typeof(item->'buy_in') IS DISTINCT FROM 'number'
    OR jsonb_typeof(item->'starting_stack') IS DISTINCT FROM 'number'
    OR (item->>'buy_in') !~ '^(0|[1-9][0-9]*)$' OR (item->>'starting_stack') !~ '^[1-9][0-9]*$'
    OR coalesce(item->>'start_time','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$'
    THEN RAISE EXCEPTION 'invalid agenda'; END IF;
   IF (item->>'start_time')::timestamptz<=p_expires THEN RAISE EXCEPTION 'invalid agenda'; END IF;
 END LOOP;
 IF EXISTS(SELECT FROM jsonb_array_elements(p_rows) x GROUP BY lower(btrim(x->>'name')),(x->>'start_time')::timestamptz
    HAVING count(*)>1) THEN RAISE EXCEPTION 'invalid agenda'; END IF;
 INSERT INTO public.assistant_agenda_versions(id,club_id,revision,actor,zone,rows,expires_at)
 VALUES(p_id,p_club,latest+1,auth.uid(),zone_name,p_rows,p_expires) RETURNING * INTO prior;
 RETURN public.assistant_agenda_result(prior);
END $$;

CREATE FUNCTION public.assistant_decide_agenda(p_club uuid,p_id uuid,p_revision integer,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE manager uuid; zone_name text; v public.assistant_agenda_versions; r public.assistant_agenda_reviews; result jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-agenda:'||p_club::text,0));
 SELECT a.manager,a.zone INTO manager,zone_name FROM public.assistant_agenda_access(p_club) a;
 IF manager IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.assistant_agenda_versions WHERE id=p_id AND club_id=p_club AND revision=p_revision;
 IF NOT FOUND OR v.actor=manager OR p_action IS NULL OR p_action NOT IN ('approve','reject','publish')
 THEN RAISE EXCEPTION 'refresh agenda'; END IF;
 SELECT * INTO r FROM public.assistant_agenda_reviews WHERE proposal=v.id;
 IF p_action='publish' AND r.reviewer=manager AND EXISTS(SELECT FROM public.assistant_agenda_publications WHERE proposal=v.id)
 THEN RETURN public.assistant_agenda_result(v); END IF;
 IF v.zone<>zone_name OR EXISTS(SELECT FROM public.assistant_agenda_versions WHERE club_id=p_club AND revision>v.revision)
 THEN RAISE EXCEPTION 'refresh agenda' USING ERRCODE='40001'; END IF;
 IF v.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'agenda expired'; END IF;
 PERFORM 1 FROM public.club_dealer_controls WHERE club_id=p_club AND user_id=v.actor FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'staff access changed' USING ERRCODE='42501'; END IF;
 IF p_action<>'publish' THEN
   IF r.proposal IS NULL THEN
     INSERT INTO public.assistant_agenda_reviews(proposal,reviewer,decision) VALUES(v.id,manager,p_action);
   ELSIF r.reviewer<>manager OR r.decision<>p_action THEN RAISE EXCEPTION 'decision conflict'; END IF;
   RETURN public.assistant_agenda_result(v);
 END IF;
 IF r.decision IS DISTINCT FROM 'approve' OR r.reviewer IS DISTINCT FROM manager THEN RAISE EXCEPTION 'approval required'; END IF;
 IF EXISTS(SELECT FROM public.tournaments t JOIN jsonb_array_elements(v.rows) x
    ON t.club_id=p_club AND t.start_time=(x->>'start_time')::timestamptz AND lower(btrim(t.name))=lower(btrim(x->>'name'))
    WHERE t.deleted_at IS NULL) THEN RAISE EXCEPTION 'already scheduled'; END IF;
 result:=public.create_tournament_schedule_batch_v1(v.rows,v.id,manager);
 IF result->>'ok' IS DISTINCT FROM 'true' OR result->>'request_id' IS DISTINCT FROM v.id::text
 OR result->>'actor_id' IS DISTINCT FROM manager::text
 OR (result->>'count')::integer IS DISTINCT FROM jsonb_array_length(v.rows)
 OR jsonb_array_length(result->'tournaments') IS DISTINCT FROM jsonb_array_length(v.rows)
 OR EXISTS(SELECT FROM jsonb_array_elements(result->'tournaments') t WHERE t->>'club_id' IS DISTINCT FROM p_club::text
   OR t->>'ok' IS DISTINCT FROM 'true' OR t->>'tournament_id' IS NULL)
 THEN RAISE EXCEPTION 'native schedule not confirmed'; END IF;
 IF v.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'agenda expired'; END IF;
 INSERT INTO public.assistant_agenda_publications(proposal,publisher,receipt) VALUES(v.id,manager,result);
 RETURN public.assistant_agenda_result(v);
END $$;

REVOKE ALL ON FUNCTION public.assistant_agenda_access(uuid),public.assistant_agenda_result(public.assistant_agenda_versions),
 public.assistant_tour_agenda(uuid),public.assistant_propose_agenda(uuid,integer,uuid,jsonb,timestamptz),
 public.assistant_decide_agenda(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_agenda(uuid),public.assistant_propose_agenda(uuid,integer,uuid,jsonb,timestamptz),
 public.assistant_decide_agenda(uuid,uuid,integer,text) TO authenticated;
COMMIT;
