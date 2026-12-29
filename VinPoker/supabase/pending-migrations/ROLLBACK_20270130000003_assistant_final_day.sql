BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_registration_status(p_club uuid,p_actor uuid,p_registration uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; evidence jsonb;
BEGIN
 result:=public.assistant_registration_before_collection(p_club,p_actor,p_registration);
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT public.cashier_registration_evidence_v1(p_club,r.tournament_id,p_actor,p_registration)
 INTO evidence FROM public.tournament_registrations r WHERE r.id=p_registration;
 IF evidence IS NULL THEN RETURN NULL; END IF;
 -- An ended flight retains its seat and payment records through bagging.
 -- Never infer qualification or a Final Day seat from the original entry.
 IF EXISTS(SELECT FROM public.tournament_registrations r
   JOIN public.multi_day_flight_ends_v1 f ON f.flight_tournament_id=r.tournament_id
   WHERE r.id=p_registration AND r.club_id=p_club AND r.player_id=p_actor) THEN
   result:=(result-'tableNumber'-'seatNumber') || jsonb_build_object('seat','flight_ended');
 END IF;
 -- Keep the verified Floor tuple separate from payment and omit extra web fields.
 RETURN result || (evidence - 'total' - 'refundedAt');
END $$;
COMMIT;
