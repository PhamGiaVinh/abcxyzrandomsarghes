-- Disable customer and operations RPC grants to roll back. Arrival data never
-- moves a reservation, changes a fare, or claims partner verification.
BEGIN;
CREATE TABLE public.assistant_arrivals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 journey uuid NOT NULL REFERENCES public.assistant_journeys(id),
 ride uuid NOT NULL, slot uuid NOT NULL REFERENCES public.assistant_inventory(id),
 request_id bigint NOT NULL CHECK(request_id>0),
 flight text NOT NULL CHECK(flight ~ '^[A-Z0-9]{2}[0-9]{1,4}[A-Z]?$' AND flight ~ '^[A-Z]|^.[A-Z]'),
 eta timestamptz NOT NULL CHECK(isfinite(eta)),
 source text NOT NULL DEFAULT 'player' CHECK(source='player'),
 proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(), confirmed_at timestamptz,
 UNIQUE(ride,request_id)
);
CREATE INDEX assistant_arrivals_by_slot ON public.assistant_arrivals(slot,ride,request_id DESC) WHERE confirmed_at IS NOT NULL;
ALTER TABLE public.assistant_arrivals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_arrivals FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_arrival_preview(p_club uuid,p_bot bigint,p_chat bigint,p_ride uuid,
 p_request bigint,p_sent bigint,p_flight text,p_eta timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j uuid; slot_id uuid; route text; pickup timestamptz; a public.assistant_arrivals;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_request IS NULL OR p_request<=0 OR p_eta IS NULL OR NOT isfinite(p_eta) OR p_flight IS NULL
 OR p_flight !~ '^[A-Z0-9]{2}[0-9]{1,4}[A-Z]?$' OR p_flight !~ '^[A-Z]|^.[A-Z]' THEN RETURN NULL; END IF;
 SELECT q.id,i.id,i.label,i.starts_at INTO j,slot_id,route,pickup
 FROM public.assistant_journeys q JOIN public.assistant_links l ON l.id=q.binding
 JOIN public.clubs c ON c.id=l.club_id CROSS JOIN LATERAL jsonb_array_elements(q.result->'orders') o
 JOIN public.assistant_inventory i ON i.id=(o#>>'{slots,0,id}')::uuid
 WHERE l.club_id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL
 AND o->>'id'=p_ride::text AND o->>'kind'='ride' AND o->>'status'='CONFIRMED'
 AND i.club_id=p_club AND i.kind='ride' AND i.starts_at>clock_timestamp()
 FOR SHARE OF l,c,i FOR UPDATE OF q;
 IF NOT FOUND OR EXISTS(SELECT FROM public.assistant_arrivals WHERE ride=p_ride AND request_id>p_request)
 THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_arrivals(journey,ride,slot,request_id,flight,eta)
 VALUES(j,p_ride,slot_id,p_request,p_flight,p_eta) ON CONFLICT(ride,request_id) DO NOTHING;
 SELECT * INTO STRICT a FROM public.assistant_arrivals WHERE ride=p_ride AND request_id=p_request;
 IF a.journey<>j OR a.flight<>p_flight OR a.eta<>p_eta OR a.confirmed_at IS NOT NULL
 OR a.proposed_at<=clock_timestamp()-interval '5 minutes' THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',a.id,'ride',p_ride,'flight',a.flight,'eta',a.eta,'route',route,'pickup',pickup);
END $$;

CREATE FUNCTION public.assistant_arrival_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.assistant_arrivals;
BEGIN
 SELECT x.* INTO a FROM public.assistant_arrivals x JOIN public.assistant_journeys j ON j.id=x.journey
 JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id
 JOIN public.assistant_inventory i ON i.id=x.slot AND i.club_id=c.id
 WHERE x.id=p_id AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL AND i.starts_at>clock_timestamp()
 FOR SHARE OF l,c,i FOR UPDATE OF j,x;
 IF NOT FOUND OR EXISTS(SELECT FROM public.assistant_arrivals WHERE ride=a.ride AND request_id>a.request_id)
 THEN RETURN false; END IF;
 IF a.confirmed_at IS NOT NULL THEN RETURN true; END IF;
 IF a.proposed_at<=clock_timestamp()-interval '5 minutes' THEN RETURN false; END IF;
 UPDATE public.assistant_arrivals SET confirmed_at=clock_timestamp() WHERE id=a.id;
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_arrival_list(p_club uuid,p_slot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.eta,r.ride),'[]'::jsonb) FROM (
 SELECT DISTINCT ON (a.ride) i.club_id,a.slot,a.ride,a.flight,a.eta,a.source,a.confirmed_at,i.starts_at AS pickup,
 i.label AS route,a.eta>=i.starts_at AS needs_review
 FROM public.assistant_arrivals a JOIN public.assistant_inventory i ON i.id=a.slot
 WHERE i.club_id=p_club AND i.id=p_slot AND a.confirmed_at IS NOT NULL
 ORDER BY a.ride,a.request_id DESC) r);
END $$;
REVOKE ALL ON FUNCTION public.assistant_arrival_preview(uuid,bigint,bigint,uuid,bigint,bigint,text,timestamptz),
 public.assistant_arrival_confirm(uuid,bigint,bigint,uuid),public.assistant_arrival_list(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_arrival_preview(uuid,bigint,bigint,uuid,bigint,bigint,text,timestamptz),
 public.assistant_arrival_confirm(uuid,bigint,bigint,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.assistant_arrival_list(uuid,uuid) TO authenticated;
COMMIT;
