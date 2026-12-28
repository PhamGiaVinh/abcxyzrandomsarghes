-- Rollback: revoke authenticated RPC grants. Preserve allotments and change history.
BEGIN;
ALTER TABLE public.assistant_inventory ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0);
CREATE TABLE public.assistant_inventory_history(
 slot uuid NOT NULL REFERENCES public.assistant_inventory(id), revision integer NOT NULL,
 actor uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 previous jsonb, current_value jsonb NOT NULL, PRIMARY KEY(slot,revision)
);
ALTER TABLE public.assistant_inventory_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_inventory_history FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_inventory_list(p_club uuid,p_from timestamptz,p_until timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 IF p_from IS NULL OR p_until IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_until)
 OR p_until<=p_from OR p_until-p_from>interval '32 days' THEN RAISE invalid_parameter_value; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY starts_at,id),'[]')
 FROM public.assistant_inventory i WHERE club_id=p_club AND starts_at>=p_from AND starts_at<p_until);
END $$;

CREATE FUNCTION public.assistant_inventory_save(p_club uuid,p_resource uuid,p_kind text,p_label text,
 p_start timestamptz,p_capacity integer,p_price bigint,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid:=auth.uid(); old_row public.assistant_inventory; saved public.assistant_inventory;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor_id AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_resource IS NULL OR p_kind IS NULL OR p_kind NOT IN ('room','ride')
 OR p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 120 OR p_label~'[[:cntrl:]]'
 OR p_start IS NULL OR NOT isfinite(p_start) OR p_capacity IS NULL OR p_capacity<0
 OR p_price IS NULL OR p_price NOT BETWEEN 0 AND 1000000000000 OR p_revision IS NULL OR p_revision<0
 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||p_resource::text,0));
 IF EXISTS(SELECT FROM public.assistant_inventory WHERE club_id=p_club AND resource=p_resource
 AND (kind<>p_kind OR label<>btrim(p_label))) THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO old_row FROM public.assistant_inventory WHERE club_id=p_club AND resource=p_resource
 AND starts_at=p_start FOR UPDATE;
 IF p_start<=clock_timestamp() OR p_capacity<coalesce(old_row.reserved,0) THEN RAISE invalid_parameter_value; END IF;
 IF old_row.id IS NOT NULL AND old_row.price=p_price AND old_row.capacity=p_capacity THEN
 RETURN to_jsonb(old_row); END IF;
 IF p_revision<>coalesce(old_row.revision,0) THEN RAISE EXCEPTION 'inventory changed' USING ERRCODE='40001'; END IF;
 IF old_row.id IS NULL THEN
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(p_club,p_resource,p_kind,btrim(p_label),p_start,p_capacity,p_price) RETURNING * INTO saved;
 ELSE
 UPDATE public.assistant_inventory SET price=p_price,capacity=p_capacity,revision=revision+1
 WHERE id=old_row.id RETURNING * INTO saved;
 END IF;
 INSERT INTO public.assistant_inventory_history(slot,revision,actor,previous,current_value)
 VALUES(saved.id,saved.revision,actor_id,CASE WHEN old_row.id IS NOT NULL THEN to_jsonb(old_row) END,to_jsonb(saved));
 RETURN to_jsonb(saved);
END $$;
REVOKE ALL ON FUNCTION public.assistant_inventory_list(uuid,timestamptz,timestamptz),
 public.assistant_inventory_save(uuid,uuid,text,text,timestamptz,integer,bigint,integer)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_inventory_list(uuid,timestamptz,timestamptz),
 public.assistant_inventory_save(uuid,uuid,text,text,timestamptz,integer,bigint,integer) TO authenticated;
COMMIT;
