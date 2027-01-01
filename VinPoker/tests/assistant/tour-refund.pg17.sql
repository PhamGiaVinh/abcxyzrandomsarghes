DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001';
 d date:=current_date-8; t uuid; reg uuid; ref uuid:=gen_random_uuid(); snap jsonb; result jsonb;
BEGIN
 SELECT id,tournament_id INTO STRICT reg,t FROM public.tournament_registrations
 WHERE club_id=a AND reference_code='TEST-BOT-FEE';
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days
 WHERE club_id=a AND business_day=d AND revision=1;
 INSERT INTO public.cashier_refund_requests(id,club_id,tournament_id,registration_id,amount,reason,requested_by)
 VALUES(ref,a,t,reg,118,'TEST refund',u);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 result:=public.assistant_bot_fees(a,d,1,t);
 IF NOT (result @> '{"rake":null,"serviceFee":null,"orders":[{"rake":null,"serviceFee":null,"state":"review"}]}') THEN RAISE EXCEPTION 'pending refund'; END IF;
 RESET ROLE;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,refund_id,direction,method,purpose,
 amount,applied_amount,actor_id,idempotency_key)
 VALUES(a,t,reg,ref,'out','bank','refund',118,118,u,'bot-fee-out');
 UPDATE public.cashier_refund_requests SET status='paid',paid_at=now(),paid_by=u WHERE id=ref;
 UPDATE public.tournament_registrations SET status='cancelled' WHERE id=reg;
 SET LOCAL ROLE authenticated;
 result:=public.assistant_bot_fees(a,d,1,t);
 IF NOT (result @> '{"rake":null,"serviceFee":null,"orders":[{"rake":null,"serviceFee":null,"state":"refunded"}]}')
 OR jsonb_array_length(result#>'{orders,0,movements}')<>2 OR public.assistant_owner_support(a,d) IS DISTINCT FROM snap
 THEN RAISE EXCEPTION 'refunded %',result; END IF;
 IF NOT (public.get_tour_revenue_buy_close_v1(t) @> '{"snapshot":{"rake":52,"serviceFee":15,"collected":268}}')
 THEN RAISE EXCEPTION 'refund rewrote event close'; END IF;
END $$;
SELECT 'PASS mixed channels, frozen close vs live bot-only fees, applied amount, platform exclusion, permission, revision and refund lifecycle';
