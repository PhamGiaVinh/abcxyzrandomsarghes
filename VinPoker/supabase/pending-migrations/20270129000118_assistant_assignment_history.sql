-- Rollback: drop assistant_capture_assignments only. Preserve all existing reports.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_assignments() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 history jsonb;
BEGIN
 -- Restrict to the exact tickets counted in this revision. Include only the
 -- last pre-window take if still assigned at opening, never prior closed work.
 WITH tickets AS (
   SELECT c.id,c.opened_at,c.closed_at FROM public.assistant_support_cases c
   JOIN jsonb_array_elements_text((NEW.report#>'{sources,waiting}') ||
     (NEW.report#>'{sources,assigned}') || (NEW.report#>'{sources,closed}')) k(id)
     ON c.id=k.id::uuid
   WHERE c.club_id=NEW.club_id AND c.opened_at<hi
 ), events AS (
   SELECT e.* FROM tickets t JOIN public.assistant_case_events e ON e.case_id=t.id
   WHERE e.happened_at>=greatest(t.opened_at,lo) AND e.happened_at<hi
   AND (t.closed_at IS NULL OR e.happened_at<=t.closed_at OR e.action='close')
   UNION ALL
   SELECT e.* FROM tickets t CROSS JOIN LATERAL (
     SELECT x.* FROM public.assistant_case_events x WHERE x.case_id=t.id
     AND x.happened_at>=t.opened_at AND x.happened_at<lo
     ORDER BY x.happened_at DESC,x.id DESC LIMIT 1
   ) e WHERE e.action='take'
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id::text,'ticket',case_id,
   'actor',actor,'action',action,'at',happened_at,'carried',happened_at<lo)
   ORDER BY happened_at,id),'[]'::jsonb) INTO history FROM events;
 NEW.report:=NEW.report||jsonb_build_object('assignments',history);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_assignments() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_assignments BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_assignments();
COMMIT;
