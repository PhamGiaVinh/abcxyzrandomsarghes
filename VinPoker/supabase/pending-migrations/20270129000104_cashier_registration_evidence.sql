-- Rollback: restore Edge reader first, restore assistant_registration_status from
-- 103 with CREATE OR REPLACE, then drop cashier_registration_evidence_v1.
BEGIN;
CREATE FUNCTION public.cashier_registration_evidence_v1(
 p_club uuid,p_tournament uuid,p_player uuid,p_registration uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 r public.tournament_registrations;
 paid numeric; due numeric; refund public.cashier_refund_requests;
 evidence text; payment text; remaining numeric; invalid boolean;
BEGIN
 SELECT x.* INTO r FROM public.tournament_registrations x
 JOIN public.tournaments t ON t.id=x.tournament_id AND t.club_id=x.club_id
 WHERE x.id=p_registration AND x.player_id=p_player AND x.club_id=p_club AND x.tournament_id=p_tournament;
 IF NOT FOUND THEN RETURN NULL; END IF;
 due:=r.total_pay;
 SELECT sum(m.applied_amount) FILTER(WHERE m.club_id=p_club AND m.tournament_id=p_tournament),
   bool_or(m.club_id IS DISTINCT FROM p_club OR m.tournament_id IS DISTINCT FROM p_tournament)
 INTO paid,invalid FROM public.cashier_buyin_movements m
 WHERE m.registration_id=r.id AND m.purpose='buyin' AND m.direction='in';
 SELECT * INTO refund FROM public.cashier_refund_requests WHERE registration_id=r.id;
 IF FOUND AND (refund.club_id IS DISTINCT FROM p_club OR refund.tournament_id IS DISTINCT FROM p_tournament)
 THEN RETURN NULL; END IF;
 evidence:=CASE
  WHEN refund.status='paid' THEN 'refunded'
  WHEN invalid OR refund.status IS NOT NULL OR due IS NULL OR due<0 THEN 'review'
  WHEN due=0 AND coalesce(paid,0)=0 THEN 'no_charge'
  WHEN paid IS NULL OR paid=0 THEN 'unverified'
  WHEN paid=due THEN 'matched'
  WHEN paid>0 AND paid<due THEN 'partial'
  ELSE 'review' END;
 payment:=CASE
  WHEN evidence='refunded' THEN 'refunded'
  WHEN evidence='review' THEN 'paid_review'
  WHEN r.status='confirmed' AND evidence IN ('matched','no_charge') THEN 'confirmed'
  WHEN r.status IS DISTINCT FROM 'pending' OR r.cashier_seating_error IS NOT NULL THEN 'paid_review'
  WHEN evidence='matched' THEN 'paid_waiting_seat'
  WHEN evidence='no_charge' THEN 'unverified'
  ELSE evidence END;
 IF payment IN ('partial','paid_waiting_seat') THEN remaining:=due-paid; END IF;
 RETURN jsonb_build_object('registration',r.status,'collection',evidence,'payment',payment,
   'refund',refund.status,'refundedAt',CASE WHEN refund.status='paid' THEN refund.paid_at END,
   'received',paid::text,'remaining',remaining::text,'total',due::text);
END $$;
REVOKE ALL ON FUNCTION public.cashier_registration_evidence_v1(uuid,uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_registration_evidence_v1(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.assistant_registration_status(p_club uuid,p_actor uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; evidence jsonb;
BEGIN
 result:=public.assistant_registration_before_collection(p_club,p_actor,p_registration);
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT public.cashier_registration_evidence_v1(p_club,r.tournament_id,p_actor,p_registration)
 INTO evidence FROM public.tournament_registrations r WHERE r.id=p_registration;
 IF evidence IS NULL THEN RETURN NULL; END IF;
 -- Keep the verified Floor tuple separate from payment and omit extra web fields.
 RETURN result || (evidence - 'total' - 'refundedAt');
END $$;
COMMIT;
