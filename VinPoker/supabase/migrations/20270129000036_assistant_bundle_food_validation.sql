-- Rollback: disable bundle consumers and revoke the public bundle RPC grants.
-- Keep the original assembler private. Never bind an invalid food quote to a journey.
BEGIN;
ALTER FUNCTION public.assistant_bundle_preview(uuid,bigint,bigint,uuid,uuid,uuid)
 RENAME TO assistant_bundle_assemble;
REVOKE ALL ON FUNCTION public.assistant_bundle_assemble(uuid,bigint,bigint,uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_bundle_preview(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid,p_registration uuid,p_food uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.assistant_fnb_quotes;
BEGIN
 IF p_food IS NOT NULL THEN
 SELECT q.* INTO f FROM public.assistant_journeys j
 JOIN public.assistant_links l ON l.id=j.binding
 JOIN public.assistant_fnb_quotes q ON q.binding=l.id
 WHERE j.id=p_journey AND j.result IS NULL AND l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL AND q.id=p_food AND q.order_id IS NULL
 AND q.expires_at>clock_timestamp() FOR UPDATE OF j FOR SHARE OF l;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF public.assistant_fnb_destination(p_club,f.binding,f.registration_id) IS DISTINCT FROM f.destination
 THEN RETURN NULL; END IF;
 IF public.assistant_fnb_terms(p_club,f.destination,f.terms->'lines') IS DISTINCT FROM f.terms
 THEN RETURN NULL; END IF;
 END IF;
 RETURN public.assistant_bundle_assemble(p_club,p_bot,p_chat,p_journey,p_registration,p_food);
END $$;
REVOKE ALL ON FUNCTION public.assistant_bundle_preview(uuid,bigint,bigint,uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_preview(uuid,bigint,bigint,uuid,uuid,uuid) TO service_role;

-- Never expose historical seat numbers when an old quote is retrieved.
CREATE OR REPLACE FUNCTION public.assistant_bundle_status(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.assistant_bundles; f public.assistant_fnb_quotes; outcome jsonb;
BEGIN
 SELECT x.* INTO b FROM public.assistant_bundles x JOIN public.assistant_journeys j ON j.id=x.journey
 JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 outcome:=coalesce(b.result,CASE WHEN b.expires_at<=statement_timestamp()
 THEN jsonb_build_object('id',b.journey,'status','EXPIRED') END);
 IF b.food IS NOT NULL THEN
 IF outcome IS NULL THEN
 SELECT * INTO STRICT f FROM public.assistant_fnb_quotes WHERE id=b.food;
 IF public.assistant_fnb_destination(p_club,f.binding,f.registration_id) IS DISTINCT FROM f.destination
 THEN RETURN NULL; END IF;
 ELSE
 b.preview:=(b.preview #- '{food,seatNumber}') #- '{food,tableNumber}';
 END IF;
 END IF;
 RETURN jsonb_build_object('preview',b.preview,'result',outcome);
END $$;
COMMIT;
