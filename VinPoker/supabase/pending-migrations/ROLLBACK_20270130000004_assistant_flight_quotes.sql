BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_initial_terms(p_club uuid,p_player uuid,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.tournaments; rake bigint; fee bigint; waived boolean;
BEGIN
 SELECT * INTO t FROM public.tournaments WHERE id=p_tour AND club_id=p_club AND deleted_at IS NULL;
 IF NOT FOUND OR t.status IN ('cancelled','completed') OR t.start_time<statement_timestamp()-interval '1 hour'
 OR public.cashier_tour_active_v1(p_club) IS NOT TRUE OR public.is_tournament_registration_closed(t.id) IS NOT FALSE
 OR t.buy_in IS NULL OR t.buy_in<=0 OR coalesce(t.rake_amount,0)<0 OR coalesce(t.service_fee_amount,0)<0
 OR EXISTS(SELECT FROM public.tournament_entries WHERE tournament_id=t.id AND player_id=p_player)
 OR EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=t.id AND player_id=p_player AND status IN ('confirmed','pending'))
 THEN RETURN NULL; END IF;
 waived:=coalesce(t.free_rake_enabled,false) AND coalesce(t.free_rake_used,0)<coalesce(t.free_rake_slots,0);
 rake:=coalesce(t.rake_amount,0);
 fee:=coalesce(t.service_fee_amount,0);
 RETURN jsonb_build_object('name',t.name,'start',extract(epoch FROM t.start_time),
 'price',jsonb_build_object('buy_in',t.buy_in,'rake',CASE WHEN waived THEN 0 ELSE rake END,
 'waived_rake',CASE WHEN waived THEN rake ELSE 0 END,'service_fee',fee,'platform_fee',0,
 'total_pay',t.buy_in+fee+CASE WHEN waived THEN 0 ELSE rake END,'free_rake_applied',waived));
END $$;

CREATE OR REPLACE FUNCTION public.assistant_reentry_terms(p_club uuid,p_player uuid,p_tour uuid)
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
DROP FUNCTION public.assistant_flight_allows_purchase(uuid,uuid,text,uuid);
COMMIT;
