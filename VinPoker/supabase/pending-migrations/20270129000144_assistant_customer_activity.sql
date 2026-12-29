-- After 012, 031, 084, 099. Rollback: revoke the new grant RPC, drop the two
-- wrappers, restore prior names and authenticated grants. Keep consent history.
BEGIN;
CREATE TABLE public.assistant_activity_grants(
 event_id bigint PRIMARY KEY REFERENCES public.assistant_customer_events(id),
 notice_version integer NOT NULL CHECK(notice_version=1)
);
ALTER TABLE public.assistant_activity_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_activity_grants FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_sharing_latest ON public.assistant_customer_events(binding,ticket,id DESC)
 WHERE action IN ('share','withdraw');

ALTER FUNCTION public.assistant_my_sharing(uuid,uuid) RENAME TO assistant_basic_sharing;
ALTER FUNCTION public.assistant_customer(uuid,uuid) RENAME TO assistant_basic_customer;
REVOKE ALL ON FUNCTION public.assistant_basic_sharing(uuid,uuid),public.assistant_basic_customer(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_my_sharing(p_club uuid,p_binding uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 WITH my AS (SELECT public.assistant_basic_sharing(p_club,p_binding) AS item)
 SELECT item||jsonb_build_object('revision',coalesce(last_event.id::text,'0'),
   'activity',last_event.action IS NOT DISTINCT FROM 'share' AND g.event_id IS NOT NULL)
 FROM my LEFT JOIN LATERAL (
   SELECT id,action FROM public.assistant_customer_events
   WHERE binding=p_binding AND ticket=(item->>'ticket')::uuid AND action IN ('share','withdraw')
   ORDER BY id DESC LIMIT 1
 ) last_event ON true LEFT JOIN public.assistant_activity_grants g ON g.event_id=last_event.id
$$;

CREATE FUNCTION public.assistant_share_activity(p_club uuid,p_binding uuid,p_ticket uuid,p_expected text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE current_scope jsonb;
BEGIN
 PERFORM 1 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.id=p_binding AND l.club_id=p_club AND l.actor=auth.uid() AND c.status='approved'
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL FOR UPDATE OF l FOR SHARE OF c;
 IF NOT FOUND THEN RETURN false; END IF;
 current_scope:=public.assistant_my_sharing(p_club,p_binding);
 IF current_scope->>'ticket' IS DISTINCT FROM p_ticket::text OR p_expected IS NULL
 OR current_scope->>'revision' IS DISTINCT FROM p_expected
 OR current_scope->>'shared' IS DISTINCT FROM 'false' THEN RETURN false; END IF;
 IF NOT public.assistant_share_customer(p_club,p_binding,p_ticket,true) THEN RETURN false; END IF;
 INSERT INTO public.assistant_activity_grants VALUES
   ((public.assistant_my_sharing(p_club,p_binding)->>'revision')::bigint,1);
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_customer(p_club uuid,p_ticket uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE basic jsonb; link public.assistant_links; lang text; zone_name text; activity jsonb;
BEGIN
 -- Reuse the assignment, consent, binding locks and read audit from 012.
 basic:=public.assistant_basic_customer(p_club,p_ticket);
 IF basic IS NULL THEN RETURN NULL; END IF;
 SELECT l.* INTO STRICT link FROM public.assistant_links l JOIN public.assistant_support_cases c
 ON c.club_id=l.club_id AND c.bot_id=l.bot AND c.chat_id=l.chat
 WHERE c.id=p_ticket AND l.club_id=p_club AND l.revoked_at IS NULL AND l.confirmed_at<=c.opened_at;
 IF NOT EXISTS(SELECT FROM public.assistant_activity_grants g WHERE g.event_id=(
   SELECT id FROM public.assistant_customer_events WHERE binding=link.id AND ticket=p_ticket
   AND action IN ('share','withdraw') ORDER BY id DESC LIMIT 1)) THEN RETURN basic; END IF;
 SELECT r.locale INTO lang FROM public.assistant_support_cases c JOIN public.assistant_replies r ON r.event_key=c.offer_key
 WHERE c.id=p_ticket AND r.club_id=p_club AND r.chat_id=link.chat AND split_part(r.event_key,':',1)=link.bot::text;
 SELECT timezone INTO zone_name FROM public.club_settings WHERE club_id=p_club
 AND timezone IN (SELECT name FROM pg_catalog.pg_timezone_names);
 WITH visits AS (
   SELECT e.checked_in_at AS at_time FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id
   WHERE t.club_id=p_club AND e.player_id=link.actor AND e.checked_in_at<=statement_timestamp() AND isfinite(e.checked_in_at)
 ), meals AS (
   SELECT o.shipped_at AS at_time FROM public.assistant_fnb_quotes q
   JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=p_club AND l.actor=link.actor
   JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.player_id=l.actor AND r.club_id=l.club_id
   JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=l.club_id AND o.client_request_id='assistant:'||q.id::text
   WHERE q.confirmed_at<=o.shipped_at AND o.paid_at<=o.shipped_at AND o.shipped_at<=statement_timestamp()
     AND o.cancelled_at IS NULL
 ), services AS (
   SELECT u.used_at AS at_time,CASE WHEN u.kind='room' THEN jsonb_array_length(o->'slots') ELSE 0 END AS nights
   FROM public.assistant_service_usage u JOIN public.assistant_journeys j ON j.id=u.journey
   JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=p_club AND l.actor=link.actor
   CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o
   WHERE u.club_id=p_club AND u.used_at<=statement_timestamp() AND o->>'id'=u.order_id::text
     AND o->>'kind'=u.kind AND o->>'status'='CONFIRMED' AND o#>>'{slots,0,id}'=u.slot::text
 ), activity_dates AS (
   SELECT at_time FROM visits UNION ALL SELECT at_time FROM meals UNION ALL SELECT at_time FROM services
 )
 SELECT jsonb_build_object('language',lang,
   'firstDay',((min(at_time) AT TIME ZONE zone_name)-interval '6 hours')::date,
   'attendanceDays',CASE WHEN zone_name IS NOT NULL THEN (SELECT count(DISTINCT
     ((at_time AT TIME ZONE zone_name)-interval '6 hours')::date) FROM visits) END,
   'roomNights',(SELECT coalesce(sum(nights),0) FROM services),'meals',(SELECT count(*) FROM meals),
   'marketing',coalesce((SELECT enabled AND notice_version=1 FROM public.assistant_marketing_choices
      WHERE binding=link.id ORDER BY revision DESC LIMIT 1),false))
 INTO activity FROM activity_dates;
 RETURN basic||jsonb_build_object('activity',activity);
END $$;
REVOKE ALL ON FUNCTION public.assistant_customer(uuid,uuid),public.assistant_my_sharing(uuid,uuid),
 public.assistant_share_activity(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_customer(uuid,uuid),public.assistant_my_sharing(uuid,uuid),
 public.assistant_share_activity(uuid,uuid,uuid,text) TO authenticated;
COMMIT;
