-- Deduplicate by the VinPoker account valid throughout a reply. Unknown peers
-- stay separate even when a later binding is known. Never persist actor/chat IDs here.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_guest_reach() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a jsonb:=NEW.report->'activity'; p jsonb:=NEW.report->'privateLookups';
 lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'guestReach';
 IF lo IS NULL OR hi IS NULL OR hi<=lo OR a IS NULL OR
   (p IS NULL AND NOT NEW.report ? 'supportAccepted') OR
   (p IS NOT NULL AND NOT NEW.report ? 'telegramServed') THEN RETURN NEW; END IF;
 WITH support_keys AS (
   SELECT value AS k FROM jsonb_array_elements_text(
     (a->'answers')||(a->'offers')||(a->'clarifications')||(a->'decisions'))
 ), lookup_keys AS (
   SELECT value AS k FROM jsonb_array_elements_text((p->'ticket')||(p->'food')||(p->'journey'))
 ), delivered AS (
   SELECT k.k,l.actor,r.chat_id AS peer
   FROM support_keys k JOIN public.assistant_replies r ON r.event_key=k.k
   LEFT JOIN public.assistant_links l ON l.club_id=r.club_id AND l.chat=r.chat_id
     AND l.bot=split_part(r.event_key,':',1)::bigint AND l.confirmed_at<=r.queued_at
     AND (l.revoked_at IS NULL OR l.revoked_at>r.finished_at)
   WHERE r.club_id=NEW.club_id AND r.state='accepted' AND r.message_id>0
     AND r.queued_at>=lo AND r.finished_at>=r.queued_at AND r.finished_at<hi
   UNION ALL
   SELECT k.k,l.actor,l.chat
   FROM lookup_keys k JOIN public.assistant_lookup_receipts r ON r.id=k.k::uuid
   JOIN public.assistant_links l ON l.id=r.binding AND l.club_id=r.club_id AND l.bot=r.bot
     AND l.chat IS NOT NULL AND l.confirmed_at<=r.recorded_at
     AND (l.revoked_at IS NULL OR l.revoked_at>r.recorded_at)
   WHERE r.club_id=NEW.club_id AND r.recorded_at>=lo AND r.recorded_at<hi
 ), cohorts AS (
   SELECT actor IS NOT NULL AS linked,jsonb_agg(k ORDER BY k) AS refs
   FROM delivered GROUP BY actor,CASE WHEN actor IS NULL THEN peer END
 )
 SELECT jsonb_build_object(
   'linked',coalesce(jsonb_agg(refs ORDER BY refs->>0) FILTER(WHERE linked),'[]'),
   'unlinked',coalesce(jsonb_agg(refs ORDER BY refs->>0) FILTER(WHERE NOT linked),'[]'))
 INTO evidence FROM cohorts
 HAVING (SELECT count(*)=count(DISTINCT k) AND count(*)=
    (SELECT count(*) FROM support_keys)+(SELECT count(*) FROM lookup_keys) FROM delivered);
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('guestReach',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_guest_reach() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_z_guest_reach BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_guest_reach();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_guest_reach;
REVOKE ALL ON FUNCTION public.assistant_claim_before_guest_reach(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; r jsonb; g jsonb; a jsonb; p jsonb;
BEGIN
 job:=public.assistant_claim_before_guest_reach(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report INTO STRICT r FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 g:=r->'guestReach'; a:=r->'activity'; p:=r->'privateLookups';
 IF g IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('guestReach',jsonb_build_object(
   'linked',jsonb_array_length(g->'linked'),'unlinked',jsonb_array_length(g->'unlinked'),
   'replies',jsonb_array_length((a->'answers')||(a->'offers')||(a->'clarifications')||(a->'decisions')),
   'receipts',coalesce(jsonb_array_length((p->'ticket')||(p->'food')||(p->'journey')),0)));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
