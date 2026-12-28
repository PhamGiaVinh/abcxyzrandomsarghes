-- Rollback: disable Telegram registration and revoke both service RPCs.
-- Preserve all quotes, Cashier registrations and their immutable price snapshots.
BEGIN;
CREATE TABLE public.assistant_registration_quotes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 tournament_id uuid NOT NULL REFERENCES public.tournaments(id),
 request_id bigint NOT NULL CHECK(request_id>0),
 terms jsonb NOT NULL,
 expires_at timestamptz NOT NULL,
 registration_id uuid UNIQUE REFERENCES public.tournament_registrations(id),
 confirmed_at timestamptz,
 UNIQUE(binding,request_id),
 CHECK((registration_id IS NULL)=(confirmed_at IS NULL))
);
ALTER TABLE public.assistant_registration_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_registration_quotes FROM PUBLIC,anon,authenticated,service_role;

-- Pure preview. Cashier owns the actual fee decision and free-slot consumption.
CREATE FUNCTION public.assistant_initial_terms(p_club uuid,p_player uuid,p_tour uuid)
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
REVOKE ALL ON FUNCTION public.assistant_initial_terms(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_register_quote(p_club uuid,p_bot bigint,p_chat bigint,p_tour uuid,p_request bigint,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; q public.assistant_registration_quotes; details jsonb;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_request IS NULL OR p_request<1 THEN RETURN NULL; END IF;
 SELECT l.* INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 details:=public.assistant_initial_terms(p_club,link.actor,p_tour);
 IF details IS NULL THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at)
 VALUES(link.id,p_tour,p_request,details,clock_timestamp()+interval '5 minutes')
 ON CONFLICT(binding,request_id) DO NOTHING;
 SELECT * INTO q FROM public.assistant_registration_quotes WHERE binding=link.id AND request_id=p_request;
 IF NOT FOUND OR q.tournament_id<>p_tour OR q.terms<>details OR q.expires_at<=clock_timestamp() OR q.registration_id IS NOT NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',q.id,'expires',q.expires_at,'name',details->'name','start',details->'start',
 'total',details#>>'{price,total_pay}','buyIn',details#>>'{price,buy_in}','rake',details#>>'{price,rake}','fee',details#>>'{price,service_fee}');
END $$;

CREATE FUNCTION public.assistant_register_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_registration_quotes; player uuid; receipt jsonb; reg public.tournament_registrations;
BEGIN
 SELECT * INTO q FROM public.assistant_registration_quotes WHERE id=p_quote FOR UPDATE;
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
REVOKE ALL ON FUNCTION public.assistant_register_quote(uuid,bigint,bigint,uuid,bigint,bigint),
 public.assistant_register_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_register_quote(uuid,bigint,bigint,uuid,bigint,bigint),
 public.assistant_register_confirm(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
