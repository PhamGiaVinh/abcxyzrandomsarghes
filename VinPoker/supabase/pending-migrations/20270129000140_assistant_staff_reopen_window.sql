-- After 013, 040 and 090. Disable assistant_capture_staff_reopen_window
-- to roll back future collection. Retain all previous frozen revisions.
BEGIN;
CREATE INDEX assistant_closed_roots_by_day ON public.assistant_support_cases(club_id,closed_at)
 WHERE state='closed' AND NOT closed_for_relink;
CREATE INDEX assistant_link_observation ON public.assistant_links(club_id,bot,chat,confirmed_at)
 WHERE confirmed_at IS NOT NULL;

CREATE FUNCTION public.assistant_snapshot_staff_reopen_window() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 span constant interval:=interval '168 hours'; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'staffReopen7';
 IF lo IS NULL OR hi IS NULL OR hi<=lo THEN RETURN NEW; END IF;
 -- The observation window ends during this business day. A later link
 -- revocation must not change the result. Count the first closure only.
 WITH roots AS (
   SELECT c.*,c.closed_at+span AS deadline
   FROM public.assistant_support_cases c
   WHERE c.club_id=NEW.club_id AND c.state='closed' AND NOT c.closed_for_relink
     AND c.closed_at>=lo-span AND c.closed_at<hi-span
     AND EXISTS(SELECT FROM public.assistant_case_events e WHERE e.case_id=c.id
       AND e.action='close' AND e.happened_at>=c.closed_at AND e.happened_at<c.closed_at+span)
     AND NOT EXISTS(SELECT FROM public.assistant_case_followups f
       WHERE f.ticket=c.id AND f.recorded_at<=c.closed_at)
 ), observations AS (
   SELECT r.id,f.ticket,(
     r.opened_at<=r.closed_at AND l.id IS NOT NULL AND
     (f.ticket IS NULL OR (f.binding=l.id AND p.id IS NOT NULL
       AND p.opened_at>=r.closed_at AND p.opened_at<=f.recorded_at))
   ) IS TRUE AS measured
   FROM roots r LEFT JOIN LATERAL (
     SELECT (array_agg(b.id))[1] AS id FROM public.assistant_links b
     WHERE b.club_id=r.club_id AND b.bot=r.bot_id AND b.chat=r.chat_id
       AND b.confirmed_at<=r.opened_at AND (b.revoked_at IS NULL OR b.revoked_at>=r.deadline)
     HAVING count(*)=1
   ) l ON true
   LEFT JOIN public.assistant_case_followups f ON f.previous=r.id AND f.recorded_at<r.deadline
   LEFT JOIN public.assistant_support_cases p ON p.id=f.ticket AND p.club_id=r.club_id
     AND p.bot_id=r.bot_id AND p.chat_id=r.chat_id
 )
 SELECT jsonb_build_object(
   'eligible',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE measured),'[]'::jsonb),
   'reopened',coalesce(jsonb_object_agg(id,ticket) FILTER(WHERE measured AND ticket IS NOT NULL),'{}'::jsonb),
   'unobserved',coalesce(jsonb_agg(id ORDER BY id) FILTER(WHERE NOT measured),'[]'::jsonb))
 INTO evidence FROM observations;
 NEW.report:=NEW.report||jsonb_build_object('staffReopen7',evidence);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_staff_reopen_window()
 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_staff_reopen_window BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_staff_reopen_window();
COMMIT;
