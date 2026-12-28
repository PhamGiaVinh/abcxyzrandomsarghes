-- Only propose unambiguous, active quotes. Never execute on message receipt.
BEGIN;
CREATE FUNCTION public.assistant_bundle_select(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid; journeys uuid[]; regs uuid[]; meals uuid[]; existing public.assistant_bundles;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_kind IS NULL OR p_kind NOT IN ('register','reentry','food','register+food','reentry+food') THEN RETURN NULL; END IF;
 SELECT l.id INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT array_agg(id) INTO journeys FROM public.assistant_journeys
 WHERE binding=link AND result IS NULL AND expires_at>statement_timestamp();
 IF cardinality(journeys) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 IF p_kind<>'food' THEN
 SELECT array_agg(id) INTO regs FROM public.assistant_registration_quotes WHERE binding=link
 AND registration_id IS NULL AND expires_at>statement_timestamp()
 AND coalesce(terms#>>'{price,reentry}','false')=CASE WHEN p_kind LIKE 'reentry%' THEN 'true' ELSE 'false' END;
 IF cardinality(regs) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 END IF;
 IF p_kind LIKE '%food' THEN
 SELECT array_agg(id) INTO meals FROM public.assistant_fnb_quotes WHERE binding=link
 AND order_id IS NULL AND expires_at>statement_timestamp();
 IF cardinality(meals) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 END IF;
 RETURN public.assistant_bundle_preview(p_club,p_bot,p_chat,journeys[1],regs[1],meals[1]);
END $$;

CREATE FUNCTION public.assistant_bundle_status(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('preview',b.preview,'result',coalesce(b.result,
 CASE WHEN b.expires_at<=statement_timestamp() THEN jsonb_build_object('id',j.id,'status','EXPIRED') END))
 FROM public.assistant_bundles b JOIN public.assistant_journeys j ON j.id=b.journey
 JOIN public.assistant_links l ON l.id=j.binding JOIN public.clubs c ON c.id=l.club_id
 WHERE j.id=p_journey AND c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_bundle_select(uuid,bigint,bigint,bigint,text),
 public.assistant_bundle_status(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_bundle_select(uuid,bigint,bigint,bigint,text),
 public.assistant_bundle_status(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
