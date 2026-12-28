-- Rollback: drop this trigger then its function. Existing reports remain immutable.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_tour_sources() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sources jsonb;
BEGIN
 -- Run after assistant_capture_registrations. Keep only IDs, never finance data.
 IF jsonb_typeof(NEW.report#>'{registrations,bot}') IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 SELECT coalesce(jsonb_object_agg(r.id,r.tournament_id),'{}'::jsonb) INTO sources
 FROM jsonb_array_elements_text(NEW.report#>'{registrations,bot}') b(id)
 JOIN public.tournament_registrations r ON r.id=b.id::uuid AND r.club_id=NEW.club_id
 JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=NEW.club_id;
 IF (SELECT count(*) FROM jsonb_object_keys(sources))=jsonb_array_length(NEW.report#>'{registrations,bot}') THEN
   NEW.report:=jsonb_set(NEW.report,'{registrations,botTours}',sources);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_tour_sources() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_tour_sources BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_tour_sources();
COMMIT;
