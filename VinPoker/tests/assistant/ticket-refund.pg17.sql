-- Synthetic counterparties in the disposable T183 cluster only.
DO $$
DECLARE stage text:=current_setting('fixture.refund_step');
 cashier uuid:='91000000-0000-4000-8000-000000000081';
 floor_actor uuid:='91000000-0000-4000-8000-000000000082';
 other uuid:='91000000-0000-4000-8000-000000000002';
 r public.tournament_registrations; ref uuid; result jsonb;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 THEN RAISE EXCEPTION 'local test only'; END IF;
 SELECT * INTO STRICT r FROM public.tournament_registrations WHERE reference_code='VINREGWAIT0001'
 AND club_id='92000000-0000-4000-8000-000000000001';
 IF stage='request' THEN
   INSERT INTO auth.users(id) VALUES(cashier),(floor_actor);
   INSERT INTO public.club_cashiers(club_id,user_id) VALUES(r.club_id,cashier);
   INSERT INTO public.club_floors(club_id,user_id) VALUES(r.club_id,floor_actor);
 ELSE
   SELECT id INTO STRICT ref FROM public.cashier_refund_requests WHERE registration_id=r.id;
 END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 IF stage='request' THEN
   PERFORM set_config('request.jwt.claim.sub',r.player_id::text,true);
   IF public.cashier_request_refund_v1(r.id,'TEST refund')->>'error' IS DISTINCT FROM 'actor_not_allowed'
   THEN RAISE EXCEPTION 'player initiated refund'; END IF;
   PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
   result:=public.cashier_request_refund_v1(r.id,'TEST refund');
   ref:=(result->>'refund_id')::uuid;
   IF ref IS NULL OR result->>'status' IS DISTINCT FROM 'requested'
   OR public.cashier_request_refund_v1(r.id,'TEST refund')->>'refund_id' IS DISTINCT FROM ref::text
   OR public.cashier_complete_refund_v1(ref,400000,600000,'TESTBANK','TEST receipt')->>'error'
     IS DISTINCT FROM 'refund_amount_or_clearance_invalid'
   THEN RAISE EXCEPTION 'request or premature payout'; END IF;
 ELSIF stage='clear' THEN
   PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
   IF public.cashier_floor_clear_refund_v1(ref)->>'error' IS DISTINCT FROM 'actor_not_allowed'
   THEN RAISE EXCEPTION 'cashier self-clearance'; END IF;
   PERFORM set_config('request.jwt.claim.sub',floor_actor::text,true);
   IF public.cashier_floor_clear_refund_v1(ref)->>'status' IS DISTINCT FROM 'floor_cleared'
   OR public.cashier_floor_clear_refund_v1(ref)->>'already_cleared' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'floor clearance'; END IF;
 ELSIF stage='pay' THEN
   PERFORM set_config('request.jwt.claim.sub',other::text,true);
   IF public.cashier_complete_refund_v1(ref,400000,600000,'TESTBANK','TEST receipt')->>'error'
     IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'foreign payout'; END IF;
   PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
   IF public.cashier_complete_refund_v1(ref,400000,599999,'TESTBANK','TEST receipt')->>'error'
     IS DISTINCT FROM 'refund_amount_or_clearance_invalid' THEN RAISE EXCEPTION 'wrong sum'; END IF;
   result:=public.cashier_complete_refund_v1(ref,400000,600000,'TESTBANK','TEST receipt');
   IF result->>'amount' IS DISTINCT FROM '1000000' OR result->>'refund_id' IS DISTINCT FROM ref::text
   OR public.cashier_complete_refund_v1(ref,400000,600000,'TESTBANK','TEST receipt')->>'already_paid'
     IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'payout or replay'; END IF;
 ELSE RAISE EXCEPTION 'unknown fixture stage'; END IF;
 RESET ROLE;
 IF stage<>'pay' THEN
   IF EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=r.id AND direction='out')
   THEN RAISE EXCEPTION 'early movement'; END IF;
 ELSE
   IF NOT EXISTS(SELECT FROM public.tournament_registrations WHERE id=r.id AND status='cancelled' AND cancelled_by=cashier)
   OR NOT EXISTS(SELECT FROM public.cashier_refund_requests WHERE id=ref AND status='paid'
     AND requested_by=cashier AND floor_by=floor_actor AND paid_by=cashier)
   OR NOT EXISTS(SELECT FROM public.cashier_buyin_movements WHERE registration_id=r.id HAVING
     count(*)=4 AND sum(applied_amount) FILTER(WHERE direction='in' AND purpose='buyin')=1000000
     AND sum(amount) FILTER(WHERE direction='out' AND method='cash' AND refund_id=ref)=400000
     AND sum(amount) FILTER(WHERE direction='out' AND method='bank' AND refund_id=ref)=600000)
   THEN RAISE EXCEPTION 'refund reconciliation'; END IF;
 END IF;
END $$;
