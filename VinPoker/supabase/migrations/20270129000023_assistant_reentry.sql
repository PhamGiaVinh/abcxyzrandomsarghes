-- Rollback: disable reentry consumer and revoke service calls. Retain quotes.
BEGIN;
CREATE FUNCTION public.assistant_reentry_terms(p_club uuid,p_player uuid,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.tournaments; e public.tournament_entries; total numeric;
BEGIN
 SELECT * INTO t FROM public.tournaments WHERE id=p_tour AND club_id=p_club AND deleted_at IS NULL;
 IF NOT FOUND OR t.status IN ('cancelled','completed') OR t.current_level>coalesce(t.late_reg_close_level,6)
 OR public.cashier_tour_active_v1(p_club) IS NOT TRUE OR public.is_tournament_registration_closed(t.id) IS NOT FALSE
 OR t.buy_in IS NULL OR t.buy_in<=0 OR coalesce(t.rake_amount,0)<0 OR coalesce(t.service_fee_amount,0)<0
 THEN RETURN NULL; END IF;
 SELECT * INTO e FROM public.tournament_entries WHERE tournament_id=t.id AND player_id=p_player
 ORDER BY entry_no DESC,id DESC LIMIT 1;
 IF NOT FOUND OR e.status IS DISTINCT FROM 'busted'
 OR EXISTS(SELECT FROM public.tournament_seats WHERE tournament_id=t.id AND player_id=p_player AND is_active)
 OR EXISTS(SELECT FROM public.tournament_registrations WHERE source_entry_id=e.id AND status IN ('pending','confirmed'))
 THEN RETURN NULL; END IF;
 total:=t.buy_in::numeric+coalesce(t.rake_amount,0)+coalesce(t.service_fee_amount,0);
 IF total>9007199254740991 THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('name',t.name,'start',extract(epoch FROM t.start_time),
 'price',jsonb_build_object('buy_in',t.buy_in,'rake',coalesce(t.rake_amount,0),'waived_rake',0,
 'service_fee',coalesce(t.service_fee_amount,0),'platform_fee',0,'total_pay',total,
 'free_rake_applied',false,'reentry',true,'source_entry_id',e.id));
END $$;
REVOKE ALL ON FUNCTION public.assistant_reentry_terms(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_reentry_quote(p_club uuid,p_bot bigint,p_chat bigint,p_tour uuid,p_request bigint,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; q public.assistant_registration_quotes; details jsonb;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_request IS NULL OR p_request<1 THEN RETURN NULL; END IF;
 SELECT l.* INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 details:=public.assistant_reentry_terms(p_club,link.actor,p_tour);
 IF details IS NULL THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at)
 VALUES(link.id,p_tour,p_request,details,clock_timestamp()+interval '5 minutes')
 ON CONFLICT(binding,request_id) DO NOTHING;
 SELECT * INTO q FROM public.assistant_registration_quotes WHERE binding=link.id AND request_id=p_request;
 IF NOT FOUND OR q.tournament_id<>p_tour OR q.terms<>details OR q.expires_at<=clock_timestamp() OR q.registration_id IS NOT NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',q.id,'expires',q.expires_at,'name',details->'name','start',details->'start',
 'total',details#>>'{price,total_pay}','buyIn',details#>>'{price,buy_in}','rake',details#>>'{price,rake}','fee',details#>>'{price,service_fee}');
END $$;

CREATE FUNCTION public.assistant_reentry_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_registration_quotes; player uuid; receipt jsonb; reg public.tournament_registrations;
BEGIN
 SELECT * INTO q FROM public.assistant_registration_quotes WHERE id=p_quote AND terms#>>'{price,reentry}'='true' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 player:=public.assistant_link_actor(p_club,p_bot,p_chat,q.binding);
 IF player IS NULL THEN RETURN NULL; END IF;
 IF q.registration_id IS NULL THEN
  PERFORM 1 FROM public.tournaments WHERE id=q.tournament_id AND club_id=p_club FOR UPDATE;
  IF NOT FOUND OR q.expires_at<=clock_timestamp()
   OR public.assistant_reentry_terms(p_club,player,q.tournament_id) IS DISTINCT FROM q.terms THEN RETURN NULL; END IF;
  receipt:=public.cashier_create_app_reentry_v1(q.tournament_id,player);
  IF receipt->>'ok' IS DISTINCT FROM 'true' OR receipt->>'already_registered' IS DISTINCT FROM 'false' THEN RETURN NULL; END IF;
  IF receipt->'price_snapshot' IS DISTINCT FROM q.terms->'price' OR q.expires_at<=clock_timestamp()
  THEN RAISE EXCEPTION 'quote no longer matches' USING ERRCODE='P0001'; END IF;
  q.registration_id:=(receipt->>'registration_id')::uuid;
  UPDATE public.assistant_registration_quotes SET registration_id=q.registration_id,confirmed_at=clock_timestamp() WHERE id=q.id;
 END IF;
 SELECT * INTO STRICT reg FROM public.tournament_registrations WHERE id=q.registration_id
 AND player_id=player AND tournament_id=q.tournament_id AND club_id=p_club AND source_entry_id=(q.terms#>>'{price,source_entry_id}')::uuid;
 RETURN jsonb_build_object('reference',reg.reference_code,'total',reg.total_pay::text,'status',reg.status);
END $$;
REVOKE ALL ON FUNCTION public.assistant_reentry_quote(uuid,bigint,bigint,uuid,bigint,bigint),
 public.assistant_reentry_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reentry_quote(uuid,bigint,bigint,uuid,bigint,bigint),
 public.assistant_reentry_confirm(uuid,bigint,bigint,uuid) TO service_role;
CREATE FUNCTION public.assistant_reentry_options(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE player uuid;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120
 AND extract(epoch FROM statement_timestamp())+5 THEN RETURN NULL; END IF;
 SELECT l.actor INTO player FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.club_id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,
 'start',extract(epoch FROM start_time)) ORDER BY start_time,id),'[]'::jsonb)
 FROM (SELECT t.id,t.name,t.start_time FROM public.tournaments t
 WHERE t.club_id=p_club AND t.deleted_at IS NULL AND t.status::text IN ('scheduled','registering','active')
 AND t.start_time IS NOT NULL AND length(btrim(t.name)) BETWEEN 1 AND 200
 AND public.assistant_reentry_terms(p_club,player,t.id) IS NOT NULL
 ORDER BY t.start_time,t.id LIMIT 8) eligible);
END $$;
REVOKE ALL ON FUNCTION public.assistant_reentry_options(uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reentry_options(uuid,bigint,bigint,bigint) TO service_role;
CREATE OR REPLACE FUNCTION public.assistant_register_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_registration_quotes; player uuid; receipt jsonb; reg public.tournament_registrations;
BEGIN
 SELECT * INTO q FROM public.assistant_registration_quotes WHERE id=p_quote AND terms#>>'{price,reentry}' IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 player:=public.assistant_link_actor(p_club,p_bot,p_chat,q.binding);
 IF player IS NULL THEN RETURN NULL; END IF;
 IF q.registration_id IS NULL THEN
  PERFORM 1 FROM public.tournaments WHERE id=q.tournament_id AND club_id=p_club FOR UPDATE;
  IF NOT FOUND OR q.expires_at<=clock_timestamp()
   OR public.assistant_initial_terms(p_club,player,q.tournament_id) IS DISTINCT FROM q.terms THEN RETURN NULL; END IF;
  receipt:=public.cashier_create_app_registration_v1(q.tournament_id,player);
  IF receipt->>'ok' IS DISTINCT FROM 'true' OR receipt->>'already_registered' IS DISTINCT FROM 'false' THEN RETURN NULL; END IF;
  IF receipt->'price_snapshot' IS DISTINCT FROM q.terms->'price' OR q.expires_at<=clock_timestamp()
  THEN RAISE EXCEPTION 'quote no longer matches' USING ERRCODE='P0001'; END IF;
  q.registration_id:=(receipt->>'registration_id')::uuid;
  UPDATE public.assistant_registration_quotes SET registration_id=q.registration_id,confirmed_at=clock_timestamp() WHERE id=q.id;
 END IF;
 SELECT * INTO STRICT reg FROM public.tournament_registrations WHERE id=q.registration_id
 AND player_id=player AND tournament_id=q.tournament_id AND club_id=p_club AND source_entry_id IS NULL;
 RETURN jsonb_build_object('reference',reg.reference_code,'total',reg.total_pay::text,'status',reg.status);
END $$;
COMMIT;
