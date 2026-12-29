-- After 099, 144 and 157. To roll back in one transaction, restore only
-- assistant_snapshot_returns (099), assistant_customer (144) and
-- assistant_snapshot_entry_checkins (157) with CREATE OR REPLACE, then drop
-- assistant_verified_checkins(uuid). Keep all sealed reports and read audits.
BEGIN;
-- Parse the SQL at creation and resolve dependencies then. Invoker only.
-- Callers apply their own time windows and actor filters. The grouped
-- profile and report RPCs remain the only client-visible interfaces.
CREATE FUNCTION public.assistant_verified_checkins(p_club uuid)
RETURNS TABLE(id uuid,tournament_id uuid,player_id uuid,checked_in_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER
BEGIN ATOMIC
 SELECT e.id,e.tournament_id,e.player_id,e.checked_in_at
 FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id
 WHERE t.club_id=p_club AND e.player_id IS NOT NULL AND isfinite(e.checked_in_at)
   AND e.status<>'cancelled'
   AND (e.registration_id IS NULL OR EXISTS (
     SELECT FROM public.tournament_registrations r WHERE r.id=e.registration_id
       AND r.player_id=e.player_id AND r.tournament_id=t.id AND r.club_id=p_club));
END;
REVOKE ALL ON FUNCTION public.assistant_verified_checkins(uuid) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.assistant_snapshot_entry_checkins() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; visits jsonb;
BEGIN
 -- Corrections can carry fields from an older revision. Always rebuild.
 NEW.report:=NEW.report-'entryCheckins';
 IF lo IS NULL OR hi IS NULL OR NOT isfinite(lo) OR NOT isfinite(hi) OR hi<=lo THEN RETURN NEW; END IF;
 -- Independent check-in cohort. A player can enter multiple tournaments
 -- or re-enter in the same business day. Expose the entry evidence, not player IDs.
 WITH people AS (
   SELECT e.player_id,count(*) AS n,
     jsonb_agg(jsonb_build_object('entry',e.id,'tour',e.tournament_id,'at',e.checked_in_at)
       ORDER BY e.checked_in_at,e.id) AS entries
   FROM public.assistant_verified_checkins(NEW.club_id) e
   WHERE e.checked_in_at>=lo AND e.checked_in_at<hi
   GROUP BY e.player_id
 )
 SELECT jsonb_build_object('people',count(*),'visits',coalesce(sum(n),0),
   'groups',coalesce(jsonb_agg(entries ORDER BY entries#>>'{0,entry}'),'[]'::jsonb))
 INTO visits FROM people;
 NEW.report:=NEW.report||jsonb_build_object('entryCheckins',visits);
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_snapshot_returns() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 zone_name text:=NEW.report->>'timezone'; summary jsonb;
BEGIN
 -- Only cohorts reaching each maturity date today. No booking or chat proxies.
 WITH visits AS (
 SELECT e.player_id AS actor,e.checked_in_at AS at_time,'entry:'||e.id AS ref
 FROM public.assistant_verified_checkins(NEW.club_id) e WHERE e.checked_in_at<hi
 UNION ALL
 SELECT l.actor,o.shipped_at,'food:'||o.id
 FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=NEW.club_id
 JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=l.club_id AND r.player_id=l.actor
 JOIN public.fnb_orders o ON o.id=q.order_id AND o.club_id=l.club_id AND o.client_request_id='assistant:'||q.id::text
 WHERE q.confirmed_at<=o.shipped_at AND o.paid_at<=o.shipped_at AND o.shipped_at<hi
 AND (o.cancelled_at IS NULL OR o.cancelled_at>=hi)
 UNION ALL
 SELECT l.actor,u.used_at,u.kind||':'||u.order_id
 FROM public.assistant_service_usage u JOIN public.assistant_journeys j ON j.id=u.journey
 JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=u.club_id
 WHERE u.club_id=NEW.club_id AND u.used_at<hi
 ), days AS (
 SELECT actor,((at_time AT TIME ZONE zone_name)-interval '6 hours')::date AS d,ref,at_time FROM visits
 ), ranked AS (
 SELECT *,min(d) OVER(PARTITION BY actor) AS first_day FROM days
 ), people AS (
 SELECT NEW.business_day-first_day AS horizon,actor,
 (array_agg(ref ORDER BY at_time,ref))[1] AS first_ref,
 (array_agg(ref ORDER BY at_time,ref) FILTER(WHERE d>first_day))[1] AS repeat_ref
 FROM ranked WHERE NEW.business_day-first_day IN (7,30,90) GROUP BY actor,first_day
 ), cohorts AS (
 SELECT horizon,jsonb_agg(jsonb_build_object('first',first_ref,'repeat',repeat_ref) ORDER BY first_ref) AS refs
 FROM people GROUP BY horizon
 )
 SELECT '{"7":[],"30":[],"90":[]}'::jsonb||coalesce(jsonb_object_agg(horizon,refs),'{}'::jsonb)
 INTO summary FROM cohorts;
 NEW.report:=NEW.report||jsonb_build_object('returns',summary,'returnScope','services');
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_customer(p_club uuid,p_ticket uuid)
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
   SELECT e.checked_in_at AS at_time FROM public.assistant_verified_checkins(p_club) e
   WHERE e.player_id=link.actor AND e.checked_in_at<=statement_timestamp()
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

COMMIT;
