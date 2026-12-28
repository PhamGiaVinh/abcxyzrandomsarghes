-- Rollback: revoke bundle confirmation. Preserve independently confirmed services.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_bundle_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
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
 EXCEPTION WHEN raise_exception OR unique_violation THEN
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
COMMIT;
