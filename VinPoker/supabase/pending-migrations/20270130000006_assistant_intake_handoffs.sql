-- After 137, 138 and the daily queue wrappers. Never backfill historical reports.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_intake_handoffs() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE links jsonb;
BEGIN
 NEW.report:=NEW.report-'intakeHandoffs';
 IF NOT NEW.report ? 'standaloneCases' THEN RETURN NEW; END IF;
 -- 137 has checked the offer, decision, chat, club and cutoff for staff outcomes.
 SELECT jsonb_object_agg(i.key,c.id) INTO links
 FROM jsonb_each(NEW.report->'standaloneCases') i
 JOIN public.assistant_support_cases c ON c.offer_key=i.value->>'source'
 AND c.club_id=NEW.club_id AND NEW.report->'staffRequestRoots'->>c.id::text=c.id::text
 WHERE i.value->>'outcome'='staff';
 NEW.report:=NEW.report||jsonb_build_object('intakeHandoffs',coalesce(links,'{}'::jsonb));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_intake_handoffs() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_webhook_intake_staff BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_intake_handoffs();

ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_intake_handoffs;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_intake_handoffs(r);
 links jsonb:=r->'intakeHandoffs'; roots jsonb:=r->'staffRequestRoots';
 staff bigint:=(q->>'intakeStaff')::bigint; pending bigint;
BEGIN
 -- 129 and 134 require one terminal state per opened ticket and full root coverage.
 IF staff IS NULL OR jsonb_typeof(links) IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(links))<>staff OR
 (SELECT count(DISTINCT root) FROM jsonb_each_text(links) t(id,root)
 WHERE r->'standaloneCases'->id->>'outcome'='staff' AND roots->>root=root)<>staff
 THEN RETURN q; END IF;
 -- A closed original with an open continuation is still one open request.
 SELECT count(DISTINCT h.root) INTO pending FROM jsonb_each_text(links) h(id,root)
 JOIN jsonb_each_text(roots) t(ticket,parent) ON t.parent=h.root
 JOIN jsonb_array_elements_text((r#>'{sources,waiting}')||(r#>'{sources,assigned}')) o(id)
 ON o.id=t.ticket;
 RETURN q||jsonb_build_object('intakeStaffOpen',pending,'intakeStaffClosed',staff-pending);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
