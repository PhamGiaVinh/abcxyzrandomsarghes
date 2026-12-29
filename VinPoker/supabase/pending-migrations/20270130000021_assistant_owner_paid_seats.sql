-- Use the same classification for a frozen snapshot and an explicit owner refresh.
BEGIN;
CREATE FUNCTION public.assistant_paid_seat_summary(p_club uuid,reg jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 WITH checked AS MATERIALIZED (
   SELECT p.id,r.player_id,r.tournament_id,t.status AS tour_status,r.status AS registration,
     public.assistant_registration_status(p_club,r.player_id,r.id) AS proof
   FROM jsonb_array_elements_text(reg->'paid') p(id)
   LEFT JOIN public.tournament_registrations r ON r.id=p.id::uuid AND r.club_id=p_club
   LEFT JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=p_club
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
 RETURN summary;
END $$;
REVOKE ALL ON FUNCTION public.assistant_paid_seat_summary(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_snapshot_paid_seats() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE reg jsonb:=NEW.report->'registrations'; summary jsonb;
BEGIN
 IF jsonb_typeof(reg->'paid') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 -- Snapshot current Floor proof only for the registration cohort paid by cutoff.
 summary:=public.assistant_paid_seat_summary(NEW.club_id,reg);
 NEW.report:=jsonb_set(NEW.report,'{registrations,seatCheck}',summary);
 RETURN NEW;
END $$;

CREATE FUNCTION public.assistant_owner_paid_seats(p_club uuid,p_day date,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE reg jsonb; summary jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT report->'registrations' INTO reg FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 IF reg IS NULL OR public.assistant_bot_seat_counts(reg) IS NULL THEN RETURN NULL; END IF;
 summary:=public.assistant_paid_seat_summary(p_club,reg);
 RETURN jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,
   'asOf',summary->'asOf','states',summary->'states');
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_paid_seats(uuid,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_paid_seats(uuid,date,integer) TO authenticated;
COMMIT;
