-- Bind only newly collected CRM snapshots. Never relabel historical data.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_digest_source() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 NEW.report:=NEW.report||jsonb_build_object('crmSource',jsonb_build_object(
   'club',NEW.club_id,'day',NEW.business_day,'revision',NEW.revision,
   'readAt',statement_timestamp()));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_digest_source() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_digest_source BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_digest_source();
COMMIT;
