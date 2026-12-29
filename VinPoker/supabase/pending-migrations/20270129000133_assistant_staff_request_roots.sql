-- After 013 and 090. Rollback by disabling assistant_capture_staff_request_roots
-- on public.assistant_owner_support_days. Retain all prior snapshot evidence.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_staff_request_roots() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cutoff timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 opened jsonb:=NEW.report#>'{sources,opened}'; roots jsonb;
BEGIN
 IF cutoff IS NULL OR jsonb_typeof(opened) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 -- Follow only explicit decisions visible at cutoff. UNION bounds a cyclic
 -- history. Omit the entire metric if any source cannot be reconciled.
 WITH RECURSIVE ancestry(ticket,current_id,bot,chat) AS (
   SELECT c.id,c.id,c.bot_id,c.chat_id
   FROM jsonb_array_elements_text(opened) k(id)
   JOIN public.assistant_support_cases c ON c.id=k.id::uuid AND c.club_id=NEW.club_id
   WHERE c.opened_at>=(NEW.report->>'start')::timestamptz AND c.opened_at<cutoff
   UNION
   SELECT x.ticket,p.id,x.bot,x.chat FROM ancestry x
   JOIN public.assistant_case_followups f ON f.ticket=x.current_id AND f.recorded_at<cutoff
   JOIN public.assistant_support_cases p ON p.id=f.previous AND p.club_id=NEW.club_id
     AND p.bot_id=x.bot AND p.chat_id=x.chat AND p.closed_at<=f.recorded_at
   JOIN public.assistant_links l ON l.id=f.binding AND l.club_id=p.club_id
     AND l.bot=x.bot AND l.chat=x.chat
 )
 SELECT coalesce(jsonb_object_agg(x.ticket::text,x.current_id),'{}'::jsonb) INTO roots
 FROM ancestry x WHERE NOT EXISTS (
   SELECT FROM public.assistant_case_followups f WHERE f.ticket=x.current_id AND f.recorded_at<cutoff
 );
 NEW.report:=NEW.report-'staffRequestRoots';
 IF (SELECT count(*) FROM jsonb_object_keys(roots))=jsonb_array_length(opened) THEN
   NEW.report:=NEW.report||jsonb_build_object('staffRequestRoots',roots);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_staff_request_roots() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_staff_request_roots BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_staff_request_roots();
COMMIT;
