-- USD millionths. Revoke RPCs to disable. Keep all reservations and cap revisions.
BEGIN;
CREATE TABLE public.assistant_caps(
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 dept text NOT NULL CHECK(dept IN ('club','concierge','staff','owner','marketing')),
 revision int NOT NULL CHECK(revision>0), cap bigint NOT NULL CHECK(cap BETWEEN 0 AND 9007199254740991),
 actor uuid NOT NULL, changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(club_id,dept,revision)
);
CREATE TABLE public.assistant_model_calls(
 request_id uuid PRIMARY KEY, club_id uuid NOT NULL REFERENCES public.clubs(id),
 dept text NOT NULL CHECK(dept IN ('concierge','staff','owner','marketing')),
 model text NOT NULL CHECK(model ~ '^[A-Za-z0-9_./:-]{1,128}$'),
 business_day date NOT NULL, reserved bigint NOT NULL CHECK(reserved BETWEEN 1 AND 9007199254740991),
 actual bigint CHECK(actual BETWEEN 0 AND 9007199254740991),
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), settled_at timestamptz,
 CHECK((actual IS NULL)=(settled_at IS NULL))
);
CREATE INDEX assistant_model_month ON public.assistant_model_calls(club_id,business_day,dept);
ALTER TABLE public.assistant_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_model_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_caps,public.assistant_model_calls FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_budget(p_club uuid,p_dept text,p_expected int,p_cap bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rev int; lim bigint;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_dept IS NULL OR p_dept NOT IN ('club','concierge','staff','owner','marketing') THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-cost:'||p_club::text,0));
 SELECT revision,cap INTO rev,lim FROM public.assistant_caps WHERE club_id=p_club AND dept=p_dept ORDER BY revision DESC LIMIT 1;
 rev:=coalesce(rev,0);
 IF p_cap IS NOT NULL THEN
   IF p_expected IS DISTINCT FROM rev THEN RAISE serialization_failure; END IF;
   rev:=rev+1; lim:=p_cap;
   INSERT INTO public.assistant_caps(club_id,dept,revision,cap,actor) VALUES(p_club,p_dept,rev,lim,auth.uid());
 END IF;
 RETURN jsonb_build_object('club',p_club,'dept',p_dept,'revision',rev,'monthlyMicros',lim);
END $$;

-- Only a fresh true result authorizes one dispatch. Unknown outcomes retain the hold.
CREATE FUNCTION public.assistant_reserve_model(p_club uuid,p_dept text,p_model text,p_id uuid,p_max bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone_name text; d date; m date; ok boolean;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
 SELECT z.name INTO zone_name FROM public.clubs c JOIN public.club_settings s ON s.club_id=c.id
 JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(s)->>'timezone')
 WHERE c.id=p_club AND c.status='approved' FOR SHARE OF c,s;
 IF NOT FOUND OR p_dept IS NULL OR p_dept NOT IN ('concierge','staff','owner','marketing')
 OR p_max IS NULL OR p_max<=0 THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-cost:'||p_club::text,0));
 d:=((clock_timestamp() AT TIME ZONE zone_name)-interval '6 hours')::date;
 m:=date_trunc('month',d::timestamp)::date;
 WITH limits AS (
 SELECT DISTINCT ON (dept) dept,cap FROM public.assistant_caps
 WHERE club_id=p_club AND dept IN ('club',p_dept) ORDER BY dept,revision DESC
 )
 SELECT count(*)=2 AND bool_and(l.cap>=p_max+coalesce((
 SELECT sum(coalesce(c.actual,c.reserved)) FROM public.assistant_model_calls c
 WHERE c.club_id=p_club AND c.business_day>=m AND c.business_day<m+interval '1 month'
 AND (l.dept='club' OR c.dept=l.dept)),0)) INTO ok FROM limits l;
 IF ok IS NOT TRUE THEN RETURN false; END IF;
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved)
 VALUES(p_id,p_club,p_dept,p_model,d,p_max) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;

CREATE FUNCTION public.assistant_settle_model(p_club uuid,p_id uuid,p_actual bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_actual IS NULL THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-cost:'||p_club::text,0));
 UPDATE public.assistant_model_calls SET actual=p_actual,settled_at=clock_timestamp()
 WHERE request_id=p_id AND club_id=p_club AND actual IS NULL;
 RETURN EXISTS(SELECT FROM public.assistant_model_calls WHERE request_id=p_id AND club_id=p_club AND actual=p_actual);
END $$;
REVOKE ALL ON FUNCTION public.assistant_budget(uuid,text,int,bigint),public.assistant_reserve_model(uuid,text,text,uuid,bigint),
 public.assistant_settle_model(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_budget(uuid,text,int,bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_reserve_model(uuid,text,text,uuid,bigint),public.assistant_settle_model(uuid,uuid,bigint) TO service_role;
COMMIT;
