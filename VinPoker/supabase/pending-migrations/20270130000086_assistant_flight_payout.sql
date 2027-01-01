-- Freeze event membership for the reporting revision. No qualification or payment inference.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_flight_payout() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE links jsonb;
BEGIN
 NEW.report:=NEW.report #- '{registrations,flightFinals}';
 IF jsonb_typeof(NEW.report#>'{registrations,botTours}') IS DISTINCT FROM 'object'
   OR jsonb_typeof(NEW.payout_sources->'rows') IS DISTINCT FROM 'array'
   OR NEW.payout_sources->>'artifact' IS DISTINCT FROM NEW.digest_v2->>'artifact_id'
   OR NEW.digest_v2->>'artifact_id' IS NULL THEN RETURN NEW; END IF;
 SELECT jsonb_object_agg(f.id,jsonb_build_object('event',e.id,'final',t.id)) INTO links
 FROM (SELECT DISTINCT value::uuid AS id FROM jsonb_each_text(NEW.report#>'{registrations,botTours}')) b
 JOIN public.tournaments f ON f.id=b.id AND f.club_id=NEW.club_id AND f.phase='flight' AND f.deleted_at IS NULL
 JOIN public.tournament_events e ON e.id=f.event_id AND e.club_id=NEW.club_id
 JOIN public.tournaments t ON t.id=e.final_tournament_id AND t.event_id=e.id AND t.club_id=NEW.club_id
   AND t.phase='final' AND t.deleted_at IS NULL
 WHERE EXISTS(SELECT FROM jsonb_array_elements(NEW.payout_sources->'rows') r
   WHERE r->>'tour'=t.id::text AND r->>'event'=e.id::text AND r->>'basis' IN ('individual','global'));
 IF links IS NOT NULL THEN NEW.report:=jsonb_set(NEW.report,'{registrations,flightFinals}',links); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_flight_payout() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_verified_flight_payout BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_flight_payout();
COMMIT;
