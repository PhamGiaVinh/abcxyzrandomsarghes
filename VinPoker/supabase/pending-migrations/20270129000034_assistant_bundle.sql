-- Disable both service grants for rollback. Keep quotes and outcome for reconciliation.
BEGIN;
CREATE TABLE public.assistant_bundles(
 journey uuid PRIMARY KEY REFERENCES public.assistant_journeys(id),
 registration uuid UNIQUE REFERENCES public.assistant_registration_quotes(id),
 food uuid UNIQUE REFERENCES public.assistant_fnb_quotes(id),
 preview jsonb NOT NULL, expires_at timestamptz NOT NULL,
 result jsonb, CHECK(registration IS NOT NULL OR food IS NOT NULL)
);
ALTER TABLE public.assistant_bundles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_bundles FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_bundle_preview(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid,p_registration uuid,p_food uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.assistant_journeys; r public.assistant_registration_quotes; f public.assistant_fnb_quotes;
 b public.assistant_bundles; details jsonb; deadline timestamptz;
BEGIN
 IF p_registration IS NULL AND p_food IS NULL THEN RETURN NULL; END IF;
 SELECT a.* INTO j FROM public.assistant_journeys a JOIN public.assistant_links l ON l.id=a.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE a.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 AND a.result IS NULL FOR SHARE OF l,c FOR UPDATE OF a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 deadline:=j.expires_at;
 details:=jsonb_build_object('id',j.id,'services',j.quote);
 IF p_registration IS NOT NULL THEN
 SELECT * INTO r FROM public.assistant_registration_quotes WHERE id=p_registration AND binding=j.binding
 AND registration_id IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 deadline:=least(deadline,r.expires_at);
 details:=details||jsonb_build_object('registration',jsonb_build_object('id',r.id,'name',r.terms->'name',
 'start',r.terms->'start','reentry',coalesce(r.terms#>'{price,reentry}','false'::jsonb),'total',r.terms#>>'{price,total_pay}'));
 END IF;
 IF p_food IS NOT NULL THEN
 SELECT * INTO f FROM public.assistant_fnb_quotes WHERE id=p_food AND binding=j.binding AND order_id IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 deadline:=least(deadline,f.expires_at);
 details:=details||jsonb_build_object('food',f.terms||jsonb_build_object('id',f.id));
 END IF;
 IF deadline<=clock_timestamp() THEN RETURN NULL; END IF;
 details:=details||jsonb_build_object('expires',deadline);
 INSERT INTO public.assistant_bundles(journey,registration,food,preview,expires_at)
 VALUES(j.id,p_registration,p_food,details,deadline) ON CONFLICT DO NOTHING;
 SELECT * INTO b FROM public.assistant_bundles WHERE journey=j.id;
 IF NOT FOUND OR b.preview<>details OR b.result IS NOT NULL THEN RETURN NULL; END IF;
 RETURN b.preview;
END $$;

CREATE FUNCTION public.assistant_bundle_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.assistant_bundles; j public.assistant_journeys; reg jsonb; meal jsonb;
 services jsonb; ok boolean:=false; failed boolean:=false; outcome jsonb;
BEGIN
 SELECT a.* INTO j FROM public.assistant_journeys a JOIN public.assistant_links l ON l.id=a.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE a.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF a;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.assistant_bundles WHERE journey=j.id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF b.result IS NOT NULL THEN RETURN b.result; END IF;
 IF b.expires_at<=clock_timestamp() THEN RETURN jsonb_build_object('id',j.id,'status','EXPIRED'); END IF;
 IF b.registration IS NOT NULL THEN
 BEGIN
 IF b.preview#>>'{registration,reentry}'='true' THEN
 reg:=public.assistant_reentry_confirm(p_club,p_bot,p_chat,b.registration);
 ELSE
 reg:=public.assistant_register_confirm(p_club,p_bot,p_chat,b.registration);
 END IF;
 IF reg IS NULL OR reg->>'status' NOT IN ('pending','confirmed') THEN RAISE EXCEPTION 'registration unavailable'; END IF;
 ok:=true;
 EXCEPTION WHEN raise_exception THEN
 reg:=jsonb_build_object('status','NEEDS_REVIEW'); failed:=true;
 END;
 END IF;
 IF b.food IS NOT NULL THEN
 BEGIN
 meal:=public.assistant_fnb_confirm(p_club,p_bot,p_chat,b.food);
 IF meal IS NULL THEN RAISE EXCEPTION 'food unavailable'; END IF;
 ok:=true;
 EXCEPTION WHEN raise_exception THEN
 meal:=jsonb_build_object('status','NEEDS_REVIEW'); failed:=true;
 END;
 END IF;
 services:=public.assistant_journey_confirm(p_club,p_bot,p_chat,j.id);
 IF services IS NULL THEN RAISE EXCEPTION 'journey unavailable'; END IF;
 ok:=ok OR services->>'status' IN ('CONFIRMED','PARTIALLY_CONFIRMED');
 failed:=failed OR services->>'status'<>'CONFIRMED';
 outcome:=jsonb_strip_nulls(jsonb_build_object('id',j.id,'registration',reg,'food',meal,'services',services,
 'status',CASE WHEN NOT ok THEN 'NEEDS_REVIEW' WHEN failed THEN 'PARTIALLY_CONFIRMED' ELSE 'CONFIRMED' END));
 UPDATE public.assistant_bundles SET result=outcome WHERE journey=j.id;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.assistant_bundle_preview(uuid,bigint,bigint,uuid,uuid,uuid),
 public.assistant_bundle_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_preview(uuid,bigint,bigint,uuid,uuid,uuid),
 public.assistant_bundle_confirm(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
