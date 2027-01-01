-- Local fixture only. Exercise paid cancellation through Cashier, not the bot.
DO $$
DECLARE r public.tournament_registrations; refund uuid; response jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 THEN RAISE EXCEPTION 'isolated only'; END IF;
 SELECT * INTO STRICT r FROM public.tournament_registrations
 WHERE club_id='92000000-0000-4000-8000-000000000002'
 AND player_id='91000000-0000-4000-8000-000000000001' AND status='pending';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 IF current_setting('fixture.phase')='paid' THEN
  response:=public.cashier_record_cash_buyin_v1(r.id,r.total_pay::bigint,gen_random_uuid());
  IF response->>'seating_state' IS DISTINCT FROM 'waiting' THEN RAISE EXCEPTION 'cashier setup %',response->>'error'; END IF;
  RETURN;
 ELSIF current_setting('fixture.phase')<>'refund' THEN RAISE EXCEPTION 'invalid phase'; END IF;
 refund:=(public.cashier_request_refund_v1(r.id,'TEST refund replay')->>'refund_id')::uuid;
 IF refund IS NULL OR public.cashier_floor_clear_refund_v1(refund)->>'status' IS DISTINCT FROM 'floor_cleared'
 THEN RAISE EXCEPTION 'clearance'; END IF;
 response:=public.cashier_complete_refund_v1(refund,r.total_pay::bigint,0,NULL,'TEST replay');
 RESET ROLE;
 IF response->>'refund_id' IS DISTINCT FROM refund::text
 OR NOT EXISTS(SELECT FROM public.tournament_registrations WHERE id=r.id AND status='cancelled')
 OR NOT EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=r.id HAVING count(*)=2
   AND sum(amount) FILTER(WHERE direction='in' AND purpose='buyin')=r.total_pay
   AND sum(amount) FILTER(WHERE direction='out' AND refund_id=refund)=r.total_pay)
 THEN RAISE EXCEPTION 'refund evidence'; END IF;
END $$;
