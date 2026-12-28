-- Revoke the authenticated RPCs to roll back. Retain historical calendars.
BEGIN;
CREATE TABLE public.assistant_sla_rules(
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 dept text NOT NULL CHECK(dept IN ('support','floor','cashier','tracker','service','security')),
 revision integer NOT NULL CHECK(revision>0), effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor uuid NOT NULL, zone text NOT NULL, weekdays integer[] NOT NULL,
 opens time NOT NULL, closes time NOT NULL, minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
 enabled boolean NOT NULL,
 CHECK(cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]),
 CHECK(opens<time '24:00' AND closes<time '24:00' AND
 (CASE WHEN closes<=opens THEN interval '24 hours' ELSE interval '0' END + (closes-opens))>=interval '1 hour'),
 PRIMARY KEY(club_id,dept,revision)
);
CREATE TABLE public.assistant_sla_routes(
 case_id uuid PRIMARY KEY REFERENCES public.assistant_support_cases(id),
 dept text NOT NULL, actor uuid NOT NULL, routed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_sla_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_sla_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_sla_rules,public.assistant_sla_routes FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_sla_rule(p_club uuid,p_dept text,p_expected integer,p_days integer[],
 p_open time,p_close time,p_minutes integer,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.assistant_sla_rules; tz text;
BEGIN
 IF public.assistant_check_agent(p_club) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 SELECT z.name INTO tz FROM public.club_settings s JOIN pg_catalog.pg_timezone_names z
 ON z.name=btrim(to_jsonb(s)->>'timezone') WHERE s.club_id=p_club FOR SHARE OF s;
 IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('sla:'||p_club::text,0));
 SELECT * INTO v FROM public.assistant_sla_rules WHERE club_id=p_club AND dept=p_dept ORDER BY revision DESC LIMIT 1;
 IF p_expected IS NULL THEN RETURN CASE WHEN v.revision IS NOT NULL THEN to_jsonb(v) ELSE jsonb_build_object('club_id',p_club,'dept',p_dept,'revision',0,'zone',tz) END; END IF;
 IF coalesce(v.revision,0)<>p_expected THEN RAISE serialization_failure; END IF;
 IF cardinality(p_days)<>(SELECT count(DISTINCT d) FROM unnest(p_days) d) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_sla_rules(club_id,dept,revision,actor,zone,weekdays,opens,closes,minutes,enabled)
 VALUES(p_club,p_dept,p_expected+1,auth.uid(),tz,p_days,p_open,p_close,p_minutes,p_enabled) RETURNING * INTO v;
 RETURN to_jsonb(v);
END $$;

CREATE FUNCTION public.assistant_sla_due(p_start timestamptz,p_rule public.assistant_sla_rules)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE d date:=(p_start AT TIME ZONE p_rule.zone)::date-1; a timestamptz; b timestamptz;
 remaining interval:=make_interval(mins=>p_rule.minutes);
BEGIN
 IF p_rule.enabled IS NOT TRUE OR p_start IS NULL THEN RETURN NULL; END IF;
 -- At least one hour per service week. Include the preceding overnight shift.
 FOR i IN 0..200 LOOP
   IF extract(isodow FROM d)::int=ANY(p_rule.weekdays) THEN
     a:=greatest(p_start,(d+p_rule.opens) AT TIME ZONE p_rule.zone);
     b:=((d+(p_rule.closes<=p_rule.opens)::integer)+p_rule.closes) AT TIME ZONE p_rule.zone;
     IF b>a THEN
       IF b-a>=remaining THEN RETURN a+remaining; END IF;
       remaining:=remaining-(b-a);
     END IF;
   END IF;
   d:=d+1;
 END LOOP;
 RETURN NULL;
END $$;

CREATE FUNCTION public.assistant_sla_route(p_club uuid,p_case uuid,p_dept text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE started timestamptz;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 SELECT opened_at INTO started FROM public.assistant_support_cases
 WHERE club_id=p_club AND id=p_case AND state<>'closed' FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF NOT coalesce((SELECT enabled FROM public.assistant_sla_rules WHERE club_id=p_club AND dept=p_dept
 AND effective_at<=started ORDER BY revision DESC LIMIT 1),false) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_sla_routes(case_id,dept,actor) VALUES(p_case,p_dept,auth.uid()) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT FROM public.assistant_sla_routes WHERE case_id=p_case AND dept=p_dept);
END $$;

CREATE FUNCTION public.assistant_sla_queue(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz:=statement_timestamp(); result jsonb;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 WITH pending AS MATERIALIZED (
 SELECT c.id,coalesce(t.dept,'support') AS dept,c.opened_at,r.revision,r.zone,
 public.assistant_sla_due(c.opened_at,r) AS due
 FROM public.assistant_support_cases c LEFT JOIN public.assistant_sla_routes t ON t.case_id=c.id
 LEFT JOIN LATERAL (SELECT * FROM public.assistant_sla_rules s
 WHERE s.club_id=c.club_id AND s.dept=coalesce(t.dept,'support') AND s.effective_at<=c.opened_at
 ORDER BY revision DESC LIMIT 1) r ON true
 WHERE c.club_id=p_club AND c.state<>'closed' AND c.opened_at<=cutoff
 AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox o WHERE o.case_id=c.id AND o.state='accepted'
 AND o.message_id>0 AND o.queued_at>=c.opened_at AND o.finished_at BETWEEN o.queued_at AND cutoff)
 )
 SELECT coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('overdue',due<cutoff)
 ORDER BY due NULLS LAST,id),'[]') INTO result FROM pending p;
 RETURN jsonb_build_object('club',p_club,'asOf',cutoff,'pending',result);
END $$;
REVOKE ALL ON FUNCTION public.assistant_sla_due(timestamptz,public.assistant_sla_rules),
 public.assistant_sla_rule(uuid,text,integer,integer[],time,time,integer,boolean),
 public.assistant_sla_route(uuid,uuid,text),public.assistant_sla_queue(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_sla_rule(uuid,text,integer,integer[],time,time,integer,boolean),
 public.assistant_sla_route(uuid,uuid,text),public.assistant_sla_queue(uuid) TO authenticated;
COMMIT;
