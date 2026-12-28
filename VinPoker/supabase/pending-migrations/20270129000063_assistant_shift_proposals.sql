-- L2 only. Revoke the two entry points to roll back. Retain immutable versions.
BEGIN;
CREATE TABLE public.assistant_shift_proposals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), club_id uuid NOT NULL REFERENCES public.clubs(id),
 work_date date NOT NULL, revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), solver text NOT NULL,
 params jsonb NOT NULL, assignments jsonb NOT NULL, roster jsonb NOT NULL, zone text NOT NULL,
 UNIQUE(club_id,work_date,revision)
);
ALTER TABLE public.assistant_shift_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_shift_proposals FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_shift_access(p_club uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone text;
BEGIN
 SELECT z.name INTO zone FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id
 JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(s)->>'timezone')
 WHERE c.id=p_club AND c.status='approved' AND auth.uid() IS NOT NULL
 AND (c.owner_id=auth.uid() OR public.is_club_admin(auth.uid(),p_club) OR public.is_club_dealer_control(auth.uid(),p_club))
 FOR SHARE OF c,s;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN zone;
END $$;
REVOKE ALL ON FUNCTION public.assistant_shift_access(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_shift_proposal(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.assistant_shift_proposals;
BEGIN
 PERFORM public.assistant_shift_access(p_club);
 SELECT * INTO v FROM public.assistant_shift_proposals WHERE club_id=p_club AND work_date=p_day ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN jsonb_build_object('club_id',p_club,'work_date',p_day,'revision',0); END IF;
 RETURN to_jsonb(v)-'params'-'assignments';
END $$;

CREATE FUNCTION public.assistant_propose_shifts(p_club_id uuid,p_work_date date,p_solver_version text,
 p_params jsonb,p_assignments jsonb,p_expected integer,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone_name text; prior public.assistant_shift_proposals; latest integer; roster_rows jsonb; n integer;
BEGIN
 zone_name:=public.assistant_shift_access(p_club_id);
 IF p_request IS NULL OR p_expected IS NULL OR p_work_date IS NULL OR NOT isfinite(p_work_date)
 OR p_solver_version IS NULL OR length(btrim(p_solver_version)) NOT BETWEEN 1 AND 100
 OR jsonb_typeof(p_params) IS DISTINCT FROM 'object' OR jsonb_typeof(p_assignments) IS DISTINCT FROM 'array'
 OR jsonb_array_length(p_assignments)<1 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-shifts:'||p_club_id::text||':'||(p_work_date-date '2000-01-01')::text,0));
 SELECT * INTO prior FROM public.assistant_shift_proposals WHERE id=p_request;
 IF FOUND THEN
   IF prior.actor<>auth.uid() OR prior.club_id<>p_club_id OR prior.work_date<>p_work_date OR prior.revision<>p_expected+1
   OR prior.solver<>p_solver_version OR prior.params<>p_params OR prior.assignments<>p_assignments
   THEN RAISE invalid_parameter_value; END IF;
   RETURN to_jsonb(prior)-'params'-'assignments';
 END IF;
 SELECT coalesce(max(revision),0) INTO latest FROM public.assistant_shift_proposals WHERE club_id=p_club_id AND work_date=p_work_date;
 IF latest<>p_expected OR EXISTS(SELECT FROM public.dealer_schedule_runs WHERE club_id=p_club_id AND work_date=p_work_date AND status='published')
 THEN RAISE EXCEPTION 'shift proposal outdated' USING ERRCODE='40001'; END IF;

 -- Project recurring template times onto the selected local day, including overnight windows.
 WITH matched AS (
 SELECT d.id,d.full_name,t.id AS template,t.label,x.role,x.scheduled_start_at AS starts,x.scheduled_end_at AS ends,
 date_trunc('minute',t.scheduled_start_at AT TIME ZONE zone_name)::time AS start_time,
 date_trunc('minute',t.scheduled_end_at AT TIME ZONE zone_name)::time AS end_time
 FROM jsonb_to_recordset(p_assignments) x(dealer_id uuid,template_id uuid,role text,scheduled_start_at timestamptz,scheduled_end_at timestamptz)
 JOIN public.dealers d ON d.id=x.dealer_id AND d.club_id=p_club_id AND d.status='active' AND d.deleted_at IS NULL
 JOIN public.dealer_shift_templates t ON t.id=x.template_id AND t.club_id=p_club_id AND t.active
 WHERE x.role IN ('Dealer','Lead') AND x.scheduled_end_at>x.scheduled_start_at
 FOR SHARE OF d,t
 )
 SELECT count(DISTINCT id),jsonb_agg(to_jsonb(m)-'start_time'-'end_time' ORDER BY starts,id)
 INTO n,roster_rows FROM matched m
 WHERE starts=((p_work_date+start_time) AT TIME ZONE zone_name)
 AND ends=(((p_work_date+(end_time<=start_time)::int)+end_time) AT TIME ZONE zone_name);
 IF n<>jsonb_array_length(p_assignments) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_shift_proposals(id,club_id,work_date,revision,actor,solver,params,assignments,roster,zone)
 VALUES(p_request,p_club_id,p_work_date,latest+1,auth.uid(),p_solver_version,p_params,p_assignments,roster_rows,zone_name)
 RETURNING * INTO prior;
 RETURN to_jsonb(prior)-'params'-'assignments';
END $$;
REVOKE ALL ON FUNCTION public.assistant_shift_proposal(uuid,date),
 public.assistant_propose_shifts(uuid,date,text,jsonb,jsonb,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_shift_proposal(uuid,date),
 public.assistant_propose_shifts(uuid,date,text,jsonb,jsonb,integer,uuid) TO authenticated;
COMMIT;
