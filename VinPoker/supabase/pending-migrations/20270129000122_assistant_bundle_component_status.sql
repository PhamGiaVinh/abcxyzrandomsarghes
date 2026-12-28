-- Preserve the existing private reader ACL and service projection wrappers.
-- Rollback in one transaction by restoring the body of the private reader
-- from 26 (renamed by 50) and the meal status function from 121. Keep all grants.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_journey_status_original(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN j.result IS NOT NULL THEN j.result
   WHEN least(j.expires_at,b.expires_at)<=statement_timestamp()
     THEN jsonb_build_object('id',j.id,'status','EXPIRED')
   ELSE j.quote||jsonb_build_object('id',j.id,'expires',least(j.expires_at,b.expires_at)) END
 FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.clubs c ON c.id=l.club_id
 LEFT JOIN public.assistant_bundles b ON b.journey=j.id AND b.result IS NULL
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_status_original(uuid,bigint,bigint,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_fnb_status(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_fnb_quotes;
BEGIN
 SELECT f.* INTO q FROM public.assistant_fnb_quotes f JOIN public.assistant_links l ON l.id=f.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE f.id=p_quote AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c,f;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF q.order_id IS NULL AND EXISTS(SELECT FROM public.assistant_bundles b
    WHERE b.food=q.id AND b.result->>'status'='CANCELLED')
 THEN RETURN jsonb_build_object('status','quote_cancelled'); END IF;
 IF q.order_id IS NULL AND EXISTS(SELECT FROM public.assistant_bundles b
    WHERE b.food=q.id AND (b.result->>'status'='EXPIRED' OR (b.result IS NULL AND b.expires_at<=clock_timestamp())))
 THEN RETURN jsonb_build_object('status','quote_expired'); END IF;
 IF q.order_id IS NULL THEN RETURN jsonb_build_object('status',CASE WHEN q.expires_at<=clock_timestamp()
 THEN 'quote_expired' ELSE 'quoted' END); END IF;
 RETURN public.assistant_food_receipt(p_club,q.order_id);
END $$;
COMMIT;
