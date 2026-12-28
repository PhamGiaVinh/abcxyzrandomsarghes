-- Disable this trigger for rollback. Never rewrite existing daily snapshots.
BEGIN;
CREATE INDEX assistant_activity_day ON public.assistant_replies(club_id,queued_at);
CREATE FUNCTION public.assistant_snapshot_activity() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; activity jsonb;
BEGIN
 -- One representative event per private Telegram peer, without exposing chat IDs.
 WITH events AS (
 SELECT event_key, row_number() OVER(PARTITION BY chat_id ORDER BY queued_at,event_key) AS ordinal,
 CASE WHEN state<>'accepted' OR finished_at IS NULL OR finished_at>=hi THEN 'unconfirmed'
 WHEN support_outcome IS NOT NULL THEN 'decisions'
 WHEN needs_staff THEN 'offers'
 WHEN clarification IS NOT NULL THEN 'clarifications'
 ELSE 'answers' END AS kind
 FROM public.assistant_replies WHERE club_id=NEW.club_id AND queued_at>=lo AND queued_at<hi
 )
 SELECT jsonb_build_object(
 'contacts',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE ordinal=1),'[]'),
 'answers',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='answers'),'[]'),
 'offers',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='offers'),'[]'),
 'clarifications',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='clarifications'),'[]'),
 'decisions',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='decisions'),'[]'),
 'unconfirmed',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='unconfirmed'),'[]'))
 INTO activity FROM events;
 NEW.report:=NEW.report||jsonb_build_object('activity',activity);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_activity() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_activity BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_activity();

-- The original writer returns its pre-insert value on first creation.
ALTER FUNCTION public.assistant_owner_support(uuid,date) RENAME TO assistant_ensure_support_day;
REVOKE ALL ON FUNCTION public.assistant_ensure_support_day(uuid,date) FROM authenticated;
CREATE FUNCTION public.assistant_owner_support(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.assistant_ensure_support_day(p_club,p_day);
 RETURN (SELECT report FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day ORDER BY revision DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_support(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_support(uuid,date) TO authenticated;
COMMIT;
