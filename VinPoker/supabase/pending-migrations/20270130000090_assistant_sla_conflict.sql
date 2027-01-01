-- Preserve ACL and revision checks. A stale SLA revision cannot succeed by retrying the same request.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_sla_rule(uuid,text,integer,integer[],time,time,integer,boolean)'::regprocedure)
     IS DISTINCT FROM '3f4f48abf1b2eafc338abddac165de60506670d9a337a2468d14688ce1b395d4'
 THEN RAISE EXCEPTION 'SLA rule definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_sla_rule(p_club uuid,p_dept text,p_expected integer,p_days integer[],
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
 IF coalesce(v.revision,0)<>p_expected THEN RAISE SQLSTATE 'PT409' USING MESSAGE='SLA rule changed. Read the current revision.'; END IF;
 IF cardinality(p_days)<>(SELECT count(DISTINCT d) FROM unnest(p_days) d) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_sla_rules(club_id,dept,revision,actor,zone,weekdays,opens,closes,minutes,enabled)
 VALUES(p_club,p_dept,p_expected+1,auth.uid(),tz,p_days,p_open,p_close,p_minutes,p_enabled) RETURNING * INTO v;
 RETURN to_jsonb(v);
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
