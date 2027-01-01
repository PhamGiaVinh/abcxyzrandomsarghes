-- An expired bundle permanently owns its component IDs even if their individual
-- deadlines are later. Ignore them when assembling fresh quotes. Keep live
-- bundles eligible for identical replay and reject ambiguous live selections.
-- Rollback: restore only assistant_bundle_select and assistant_fnb_status from
-- 20270129000044 in one transaction. No historical rows or grants change.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_bundle_select(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid; journeys uuid[]; regs uuid[]; meals uuid[]; existing public.assistant_bundles;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_kind IS NULL OR p_kind NOT IN ('register','reentry','food','register+food','reentry+food') THEN RETURN NULL; END IF;
 SELECT l.id INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT array_agg(id) INTO journeys FROM public.assistant_journeys q
 WHERE binding=link AND result IS NULL AND expires_at>statement_timestamp()
 AND NOT EXISTS(SELECT FROM public.assistant_bundles b WHERE b.journey=q.id
   AND (b.result IS NOT NULL OR b.expires_at<=statement_timestamp()));
 IF cardinality(journeys) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 IF p_kind<>'food' THEN
 SELECT array_agg(id) INTO regs FROM public.assistant_registration_quotes q WHERE binding=link
 AND NOT EXISTS(SELECT FROM public.assistant_bundles b WHERE b.registration=q.id AND (b.result IS NOT NULL OR b.expires_at<=statement_timestamp()))
 AND registration_id IS NULL AND expires_at>statement_timestamp()
 AND coalesce(terms#>>'{price,reentry}','false')=CASE WHEN p_kind LIKE 'reentry%' THEN 'true' ELSE 'false' END;
 IF cardinality(regs) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 END IF;
 IF p_kind LIKE '%food' THEN
 SELECT array_agg(id) INTO meals FROM public.assistant_fnb_quotes q WHERE binding=link
 AND NOT EXISTS(SELECT FROM public.assistant_bundles b WHERE b.food=q.id AND (b.result IS NOT NULL OR b.expires_at<=statement_timestamp()))
 AND order_id IS NULL AND expires_at>statement_timestamp();
 IF cardinality(meals) IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 END IF;
 RETURN public.assistant_bundle_preview(p_club,p_bot,p_chat,journeys[1],regs[1],meals[1]);
END $$;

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
    WHERE b.food=q.id AND b.result IS NULL AND b.expires_at<=clock_timestamp())
 THEN RETURN jsonb_build_object('status','quote_expired'); END IF;
 IF q.order_id IS NULL THEN RETURN jsonb_build_object('status',CASE WHEN q.expires_at<=clock_timestamp()
 THEN 'quote_expired' ELSE 'quoted' END); END IF;
 RETURN public.assistant_food_receipt(p_club,q.order_id);
END $$;
COMMIT;
