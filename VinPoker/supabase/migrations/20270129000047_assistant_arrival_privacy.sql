-- Rollback: disable arrival intake and revoke list access before removing
-- the trigger. Never restore removed flight data from historical copies.
BEGIN;
CREATE INDEX assistant_arrivals_journey ON public.assistant_arrivals(journey);
CREATE INDEX assistant_arrivals_pending ON public.assistant_arrivals(proposed_at,id)
 WHERE confirmed_at IS NULL;

-- Link operations serialize with FOR SHARE in preview, confirmation and withdrawal.
CREATE FUNCTION public.assistant_forget_link_arrivals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.assistant_arrivals a USING public.assistant_journeys j
 WHERE j.binding=NEW.id AND j.id=a.journey;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_forget_link_arrivals() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_forget_link_arrivals AFTER UPDATE OF revoked_at ON public.assistant_links
 FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
 EXECUTE FUNCTION public.assistant_forget_link_arrivals();

-- Also filter links revoked before this migration without rewriting old data.
CREATE OR REPLACE FUNCTION public.assistant_arrival_list(p_club uuid,p_slot uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.eta,r.ride),'[]'::jsonb) FROM (
 SELECT DISTINCT ON (a.ride) i.club_id,a.slot,a.ride,a.flight,a.eta,a.source,a.confirmed_at,i.starts_at AS pickup,
 i.label AS route,a.eta>=i.starts_at AS needs_review
 FROM public.assistant_arrivals a JOIN public.assistant_inventory i ON i.id=a.slot
 JOIN public.assistant_journeys j ON j.id=a.journey JOIN public.assistant_links l ON l.id=j.binding
 WHERE i.club_id=p_club AND l.club_id=p_club AND l.revoked_at IS NULL AND l.confirmed_at IS NOT NULL
 AND i.id=p_slot AND a.confirmed_at IS NOT NULL
 ORDER BY a.ride,a.request_id DESC) r);
END $$;

-- Owner-only database worker. Never purge a confirmed pickup on a timer.
CREATE FUNCTION public.assistant_expire_arrival_drafts() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 WITH expired AS (
   SELECT id FROM public.assistant_arrivals
   WHERE confirmed_at IS NULL AND proposed_at<=statement_timestamp()-interval '5 minutes'
   ORDER BY proposed_at,id LIMIT 500 FOR UPDATE SKIP LOCKED
 )
 DELETE FROM public.assistant_arrivals a USING expired e WHERE a.id=e.id AND a.confirmed_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.assistant_expire_arrival_drafts() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
