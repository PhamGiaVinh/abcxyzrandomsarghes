-- Rollback: drop assistant_capture_shift_activity. Preserve approval and publication receipts.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_shift_activity() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 activity jsonb;
BEGIN
 -- Count decisions and publications by action time, never by scheduled work date.
 WITH events AS (
   SELECT p.id,p.work_date,p.revision,r.decision AS action,r.reviewed_at AS happened,
     r.reviewer AS actor,NULL::uuid AS run_id
   FROM public.assistant_shift_proposals p
   JOIN public.assistant_shift_reviews r ON r.proposal_id=p.id
   WHERE p.club_id=NEW.club_id AND r.reviewed_at>=lo AND r.reviewed_at<hi
   UNION ALL
   SELECT p.id,p.work_date,p.revision,'published',s.published_at,s.publisher,s.run_id
   FROM public.assistant_shift_proposals p
   JOIN public.assistant_shift_reviews r ON r.proposal_id=p.id AND r.decision='approved'
   JOIN public.assistant_shift_publications s ON s.proposal_id=p.id
   JOIN public.dealer_schedule_runs d ON d.id=s.run_id AND d.club_id=p.club_id AND d.work_date=p.work_date
   WHERE p.club_id=NEW.club_id AND s.published_at>=lo AND s.published_at<hi
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('proposal',id,'workDate',work_date,
   'revision',revision,'action',action,'at',happened,'actor',actor,'run',run_id)
   ORDER BY happened,id,action),'[]'::jsonb) INTO activity FROM events;
 NEW.report:=NEW.report||jsonb_build_object('shiftActivity',activity);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_shift_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_shift_activity BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_shift_activity();
COMMIT;
