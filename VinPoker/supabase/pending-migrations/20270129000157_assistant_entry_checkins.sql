-- Roll back atomically: drop assistant_owner_claim(uuid,bigint), rename
-- assistant_claim_before_checkins back to it and restore service_role EXECUTE.
-- Drop assistant_capture_entry_checkins and assistant_snapshot_entry_checkins().
-- Retain sealed snapshots. This migration never updates Floor or Cashier data.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_entry_checkins() RETURNS trigger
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
   FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id
   WHERE t.club_id=NEW.club_id AND e.checked_in_at>=lo AND e.checked_in_at<hi
     AND e.player_id IS NOT NULL AND e.status<>'cancelled'
     AND (e.registration_id IS NULL OR EXISTS (
       SELECT FROM public.tournament_registrations r WHERE r.id=e.registration_id
         AND r.player_id=e.player_id AND r.tournament_id=t.id AND r.club_id=NEW.club_id))
   GROUP BY e.player_id
 )
 SELECT jsonb_build_object('people',count(*),'visits',coalesce(sum(n),0),
   'groups',coalesce(jsonb_agg(entries ORDER BY entries#>>'{0,entry}'),'[]'::jsonb))
 INTO visits FROM people;
 NEW.report:=NEW.report||jsonb_build_object('entryCheckins',visits);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_entry_checkins() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_entry_checkins BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_entry_checkins();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_checkins;
REVOKE ALL ON FUNCTION public.assistant_claim_before_checkins(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; totals jsonb;
BEGIN
 job:=public.assistant_claim_before_checkins(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'entryCheckins' INTO STRICT totals FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF totals IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('entryCheckins',jsonb_build_object(
   'people',totals->'people','visits',totals->'visits'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
