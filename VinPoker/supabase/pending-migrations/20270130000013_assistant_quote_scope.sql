-- Only label pending quotes. Preserve stored receipts, club checks and the bundle deadline.
-- Restore the prior reader on rollback. Older responses cannot reissue a keyboard.
BEGIN;
DO $guard$
DECLARE reader regprocedure:='public.assistant_journey_status_original(uuid,bigint,bigint,uuid)'::regprocedure;
BEGIN
 IF NOT EXISTS (SELECT FROM pg_catalog.pg_proc WHERE oid=reader AND prosecdef AND provolatile='s'
   AND btrim(regexp_replace(prosrc,'[[:space:]]+',' ','g'))=$source$SELECT CASE WHEN j.result IS NOT NULL THEN j.result WHEN least(j.expires_at,b.expires_at)<=statement_timestamp() THEN jsonb_build_object('id',j.id,'status','EXPIRED') ELSE j.quote||jsonb_build_object('id',j.id,'expires',least(j.expires_at,b.expires_at)) END FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id LEFT JOIN public.assistant_bundles b ON b.journey=j.id AND b.result IS NULL WHERE j.id=p_journey AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL$source$)
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) actor
   WHERE has_function_privilege(actor,reader,'EXECUTE'))
 THEN RAISE EXCEPTION 'journey quote reader drift'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.assistant_journey_status_original(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN j.result IS NOT NULL THEN j.result
   WHEN least(j.expires_at,b.expires_at)<=statement_timestamp()
     THEN jsonb_build_object('id',j.id,'status','EXPIRED')
   ELSE j.quote||jsonb_build_object('id',j.id,'expires',least(j.expires_at,b.expires_at),
     'scope',CASE WHEN EXISTS(SELECT FROM public.assistant_bundles linked WHERE linked.journey=j.id)
       THEN 'bundle' ELSE 'standalone' END) END
 FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.clubs c ON c.id=l.club_id
 LEFT JOIN public.assistant_bundles b ON b.journey=j.id AND b.result IS NULL
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_status_original(uuid,bigint,bigint,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
