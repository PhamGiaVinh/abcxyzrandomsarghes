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

CREATE OR REPLACE FUNCTION public.assistant_snapshot_paid_seats() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE reg jsonb:=NEW.report->'registrations'; summary jsonb;
BEGIN
 IF jsonb_typeof(reg->'paid') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 -- Snapshot current Floor proof only for the registration cohort paid by cutoff.
 WITH checked AS MATERIALIZED (
   SELECT p.id,r.player_id,r.tournament_id,t.status AS tour_status,r.status AS registration,
     public.assistant_registration_status(NEW.club_id,r.player_id,r.id) AS proof
   FROM jsonb_array_elements_text(reg->'paid') p(id)
   LEFT JOIN public.tournament_registrations r ON r.id=p.id::uuid AND r.club_id=NEW.club_id
   LEFT JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=NEW.club_id
 ), grouped AS (
   SELECT id,CASE
     WHEN proof->>'payment'='refunded' THEN 'refunded'
     WHEN proof IS NULL OR proof->>'refund' IS NOT NULL THEN 'review'
     WHEN proof->>'seat'='flight_ended' OR tour_status IN ('completed','cancelled') OR registration='cancelled' THEN 'closed'
     WHEN proof @> '{"seat":"current","payment":"confirmed","collection":"matched"}' THEN 'seated'
     WHEN proof @> '{"seat":"waiting","payment":"paid_waiting_seat","collection":"matched"}' THEN 'waiting'
     WHEN proof @> '{"seat":"review","payment":"confirmed","collection":"matched"}'
       AND (SELECT count(*)=1 AND bool_and((e.status='busted' AND e.player_id=checked.player_id
         AND e.tournament_id=checked.tournament_id AND NOT EXISTS(
           SELECT FROM public.tournament_seats s WHERE s.entry_id=e.id AND s.is_active
         )) IS TRUE)
         FROM public.tournament_entries e WHERE e.registration_id=checked.id::uuid)
       THEN 'closed'
     ELSE 'review' END AS state FROM checked
 )
 SELECT jsonb_build_object('asOf',statement_timestamp(),
   'botPaid',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE (reg->'bot') ? id),'[]'),
   'states',coalesce(jsonb_object_agg(id,state),'{}'))
 INTO summary FROM grouped;
 NEW.report:=jsonb_set(NEW.report,'{registrations,seatCheck}',summary);
 RETURN NEW;
END $$;
COMMIT;
