-- Rollback: restore assistant_claim_before_seat_counts as assistant_owner_claim
-- with service_role execution. Drop capture trigger and function. Keep snapshots.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_paid_seats() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE reg jsonb:=NEW.report->'registrations'; summary jsonb;
BEGIN
 IF jsonb_typeof(reg->'paid') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 -- Snapshot current Floor proof only for the registration cohort paid by cutoff.
 WITH checked AS MATERIALIZED (
   SELECT p.id,t.status AS tour_status,r.status AS registration,
     public.assistant_registration_status(NEW.club_id,r.player_id,r.id) AS proof
   FROM jsonb_array_elements_text(reg->'paid') p(id)
   LEFT JOIN public.tournament_registrations r ON r.id=p.id::uuid AND r.club_id=NEW.club_id
   LEFT JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=NEW.club_id
 ), grouped AS (
   SELECT id,CASE
     WHEN proof->>'payment'='refunded' THEN 'refunded'
     WHEN proof IS NULL OR proof->>'refund' IS NOT NULL THEN 'review'
     WHEN tour_status IN ('completed','cancelled') OR registration='cancelled' THEN 'closed'
     WHEN proof @> '{"seat":"current","payment":"confirmed","collection":"matched"}' THEN 'seated'
     WHEN proof @> '{"seat":"waiting","payment":"paid_waiting_seat","collection":"matched"}' THEN 'waiting'
     ELSE 'review' END AS state FROM checked
 )
 SELECT jsonb_build_object('asOf',statement_timestamp(),
   'botPaid',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE (reg->'bot') ? id),'[]'),
   'states',coalesce(jsonb_object_agg(id,state),'{}'))
 INTO summary FROM grouped;
 NEW.report:=jsonb_set(NEW.report,'{registrations,seatCheck}',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_paid_seats() FROM PUBLIC,anon,authenticated,service_role;
-- PostgreSQL orders same-event triggers by name. Capture after assistant_capture_registrations.
CREATE TRIGGER assistant_capture_seat_counts BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_paid_seats();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_seat_counts;
REVOKE ALL ON FUNCTION public.assistant_claim_before_seat_counts(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb; counts jsonb;
BEGIN
 job:=public.assistant_claim_before_seat_counts(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{registrations,seatCheck}' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 SELECT jsonb_build_object('botPaid',jsonb_array_length(summary->'botPaid'),
   'seated',count(*) FILTER(WHERE value='seated'),'waiting',count(*) FILTER(WHERE value='waiting'),
   'review',count(*) FILTER(WHERE value='review'),'closed',count(*) FILTER(WHERE value='closed'),
   'refunded',count(*) FILTER(WHERE value='refunded'))
 INTO counts FROM jsonb_each_text(summary->'states');
 RETURN job||jsonb_build_object('seatCheck',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
