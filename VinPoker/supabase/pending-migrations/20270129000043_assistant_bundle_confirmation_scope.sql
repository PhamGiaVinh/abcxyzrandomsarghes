-- Rollback: disable standalone and bundle confirmation grants together.
-- Preserve outcomes. Do not expose the internal writers to API roles.
BEGIN;
-- The standalone entry points lock the same quote as bundle assembly.
-- Check membership in a separate statement after acquiring the lock.
-- A completed item may replay its existing receipt but never create a second order.

ALTER FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_journey_confirm_item;
REVOKE ALL ON FUNCTION public.assistant_journey_confirm_item(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_journey_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE completed boolean; parent uuid;
BEGIN
 SELECT q.result IS NOT NULL INTO completed FROM public.assistant_journeys q
 JOIN public.assistant_links l ON l.id=q.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE q.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT completed THEN
   SELECT journey INTO parent FROM public.assistant_bundles WHERE journey=p_journey;
   IF FOUND THEN RETURN jsonb_build_object('status','BUNDLED','id',parent); END IF;
 END IF;
 RETURN public.assistant_journey_confirm_item(p_club,p_bot,p_chat,p_journey);
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_confirm(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_register_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_register_confirm_item;
REVOKE ALL ON FUNCTION public.assistant_register_confirm_item(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_register_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE completed boolean; parent uuid;
BEGIN
 SELECT q.registration_id IS NOT NULL INTO completed FROM public.assistant_registration_quotes q
 JOIN public.assistant_links l ON l.id=q.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE q.id=p_quote AND c.id=p_club AND c.status='approved' AND q.terms#>>'{price,reentry}' IS NULL
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT completed THEN
   SELECT journey INTO parent FROM public.assistant_bundles WHERE registration=p_quote;
   IF FOUND THEN RETURN jsonb_build_object('status','BUNDLED','id',parent); END IF;
 END IF;
 RETURN public.assistant_register_confirm_item(p_club,p_bot,p_chat,p_quote);
END $$;
REVOKE ALL ON FUNCTION public.assistant_register_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_register_confirm(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_reentry_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_reentry_confirm_item;
REVOKE ALL ON FUNCTION public.assistant_reentry_confirm_item(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_reentry_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE completed boolean; parent uuid;
BEGIN
 SELECT q.registration_id IS NOT NULL INTO completed FROM public.assistant_registration_quotes q
 JOIN public.assistant_links l ON l.id=q.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE q.id=p_quote AND c.id=p_club AND c.status='approved' AND q.terms#>>'{price,reentry}'='true'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT completed THEN
   SELECT journey INTO parent FROM public.assistant_bundles WHERE registration=p_quote;
   IF FOUND THEN RETURN jsonb_build_object('status','BUNDLED','id',parent); END IF;
 END IF;
 RETURN public.assistant_reentry_confirm_item(p_club,p_bot,p_chat,p_quote);
END $$;
REVOKE ALL ON FUNCTION public.assistant_reentry_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reentry_confirm(uuid,bigint,bigint,uuid) TO service_role;

ALTER FUNCTION public.assistant_fnb_confirm(uuid,bigint,bigint,uuid) RENAME TO assistant_fnb_confirm_item;
REVOKE ALL ON FUNCTION public.assistant_fnb_confirm_item(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_fnb_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE completed boolean; parent uuid;
BEGIN
 SELECT q.order_id IS NOT NULL INTO completed FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE q.id=p_quote AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT completed THEN
   SELECT journey INTO parent FROM public.assistant_bundles WHERE food=p_quote;
   IF FOUND THEN RETURN jsonb_build_object('status','BUNDLED','id',parent); END IF;
 END IF;
 RETURN public.assistant_fnb_confirm_item(p_club,p_bot,p_chat,p_quote);
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_confirm(uuid,bigint,bigint,uuid) TO service_role;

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
 reg:=public.assistant_reentry_confirm_item(p_club,p_bot,p_chat,b.registration);
 ELSE
 reg:=public.assistant_register_confirm_item(p_club,p_bot,p_chat,b.registration);
 END IF;
 IF reg IS NULL OR reg->>'status' NOT IN ('pending','confirmed') THEN RAISE EXCEPTION 'registration unavailable'; END IF;
 ok:=true;
 EXCEPTION WHEN raise_exception OR unique_violation THEN
 reg:=jsonb_build_object('status','NEEDS_REVIEW'); failed:=true;
 END;
 END IF;
 IF b.food IS NOT NULL THEN
 BEGIN
 meal:=public.assistant_fnb_confirm_item(p_club,p_bot,p_chat,b.food);
 IF meal IS NULL THEN RAISE EXCEPTION 'food unavailable'; END IF;
 ok:=true;
 EXCEPTION WHEN raise_exception THEN
 meal:=jsonb_build_object('status','NEEDS_REVIEW'); failed:=true;
 END;
 END IF;
 services:=public.assistant_journey_confirm_item(p_club,p_bot,p_chat,j.id);
 IF services IS NULL THEN RAISE EXCEPTION 'journey unavailable'; END IF;
 ok:=ok OR services->>'status' IN ('CONFIRMED','PARTIALLY_CONFIRMED');
 failed:=failed OR services->>'status'<>'CONFIRMED';
 outcome:=jsonb_strip_nulls(jsonb_build_object('id',j.id,'registration',reg,'food',meal,'services',services,
 'status',CASE WHEN NOT ok THEN 'NEEDS_REVIEW' WHEN failed THEN 'PARTIALLY_CONFIRMED' ELSE 'CONFIRMED' END));
 UPDATE public.assistant_bundles SET result=outcome WHERE journey=j.id;
 RETURN outcome;
END $$;
COMMIT;
