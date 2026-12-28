-- Independent Cashier evidence for the existing registration and Floor projection.
-- Rollback in one transaction: drop the new wrapper, rename the private reader back.
BEGIN;
ALTER FUNCTION public.assistant_registration_status(uuid,uuid,uuid)
 RENAME TO assistant_registration_before_collection;
REVOKE ALL ON FUNCTION public.assistant_registration_before_collection(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_registration_status(p_club uuid,p_actor uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; due numeric; paid numeric; evidence text;
BEGIN
 result:=public.assistant_registration_before_collection(p_club,p_actor,p_registration);
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT r.total_pay INTO STRICT due FROM public.tournament_registrations r
 WHERE r.id=p_registration AND r.player_id=p_actor AND r.club_id=p_club;
 paid:=(result->>'received')::numeric;
 evidence:=CASE
  WHEN result->>'refund'='paid' THEN 'refunded'
  WHEN result->>'refund' IS NOT NULL OR due IS NULL OR due<0 THEN 'review'
  WHEN due=0 AND coalesce(paid,0)=0 THEN 'no_charge'
  WHEN paid IS NULL OR paid=0 THEN 'unverified'
  WHEN paid=due THEN 'matched'
  WHEN paid>0 AND paid<due THEN 'partial'
  ELSE 'review' END;
 -- Never treat an inconsistent applied total as settled or request the difference.
 IF evidence='review' OR (result->>'registration'='confirmed' AND evidence IN ('partial','unverified')) THEN
   result:=result||jsonb_build_object('payment','paid_review','remaining',NULL);
 END IF;
 RETURN result||jsonb_build_object('collection',evidence);
END $$;
REVOKE ALL ON FUNCTION public.assistant_registration_status(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
