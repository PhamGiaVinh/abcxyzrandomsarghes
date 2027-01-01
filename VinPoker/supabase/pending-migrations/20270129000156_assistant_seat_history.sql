-- Rollback in one transaction: drop the wrapper, rename assistant_claim_before_seat_history
-- to assistant_owner_claim and restore service_role EXECUTE. Drop the trigger and
-- assistant_snapshot_seat_history(). Preserve existing reports and delivery receipts.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_seat_history() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE seats jsonb:=NEW.report#>'{registrations,seatCheck}';
 cutoff timestamptz:=(seats->>'asOf')::timestamptz; evidence jsonb;
BEGIN
 IF cutoff IS NULL OR jsonb_typeof(seats->'states') IS DISTINCT FROM 'object' THEN RETURN NEW; END IF;
 -- A past assignment survives a closed session. Never infer current position,
 -- attendance or absence of a draw from this positive evidence alone.
 WITH matched AS (
   SELECT r.id AS registration,h.id AS assignment,d.id AS receipt,h.created_at,
     count(*) OVER (PARTITION BY d.id) AS matches,
     count(*) OVER (PARTITION BY h.id) AS tickets
   FROM jsonb_object_keys(seats->'states') p(id)
   JOIN public.tournament_registrations r ON r.id=p.id::uuid AND r.club_id=NEW.club_id
   JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=NEW.club_id
   JOIN public.tournament_entries e ON e.registration_id=r.id AND e.tournament_id=t.id AND e.player_id=r.player_id
   JOIN public.seat_draw_receipts d ON d.entry_id=e.id AND d.tournament_id=t.id AND d.player_id=e.player_id
     AND (d.registration_id IS NULL OR d.registration_id=r.id) AND d.issued_at<=cutoff
   JOIN public.tournament_seats s ON s.id=d.seat_id AND s.tournament_id=t.id AND s.entry_id=e.id
     AND s.player_id=e.player_id AND s.seat_number=d.seat_number AND s.created_at<=cutoff
   JOIN public.table_sessions ts ON ts.id=s.table_session_id AND ts.club_id=NEW.club_id
     AND ts.game_table_id=d.table_id AND ts.tournament_id=t.id
   JOIN public.seat_assignment_history h ON h.entry_id=e.id AND h.tournament_id=t.id AND h.player_id=e.player_id
     AND h.to_table_id=d.table_id AND h.to_table_number=d.table_number AND h.to_seat_number=d.seat_number
     AND h.metadata->>'destination_session_id'=ts.id::text
     AND h.metadata->>'to_tournament_table_id'=s.tournament_table_id::text
     AND h.created_at<=cutoff AND (ts.closed_at IS NULL OR h.created_at<=ts.closed_at)
     AND (h.metadata->>'receipt_code'=d.receipt_code OR
       (NOT h.metadata ? 'receipt_code' AND h.created_at=d.issued_at AND s.created_at=d.issued_at))
 ), first_proof AS (
   SELECT DISTINCT ON (registration) * FROM matched WHERE matches=1 AND tickets=1
   ORDER BY registration,created_at,assignment
 )
 SELECT coalesce(jsonb_object_agg(registration,jsonb_build_object(
   'assignment',assignment,'receipt',receipt,'at',created_at)),'{}'::jsonb)
 INTO evidence FROM first_proof;
 NEW.report:=jsonb_set(NEW.report,'{registrations,seatCheck,history}',evidence);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_seat_history() FROM PUBLIC,anon,authenticated,service_role;
-- Runs after assistant_capture_seat_counts.
CREATE TRIGGER assistant_capture_seat_history BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_seat_history();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_seat_history;
REVOKE ALL ON FUNCTION public.assistant_claim_before_seat_history(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; history jsonb; verified bigint;
BEGIN
 job:=public.assistant_claim_before_seat_history(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'seatCheck' THEN RETURN job; END IF;
 SELECT report#>'{registrations,seatCheck,history}' INTO STRICT history
 FROM public.assistant_owner_support_days WHERE club_id=p_club
 AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(history)='object' THEN
   SELECT count(*) INTO verified FROM jsonb_object_keys(history);
   job:=jsonb_set(job,'{seatCheck,historyVerified}',to_jsonb(verified));
 END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
