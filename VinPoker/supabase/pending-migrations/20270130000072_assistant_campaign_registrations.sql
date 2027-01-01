-- Same-day sequence only. No causal attribution, payment assertion or conversation text.
BEGIN;
CREATE FUNCTION public.assistant_capture_campaign_registrations() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 replies jsonb:=NEW.report#>'{privateCampaigns,responded}';
 created jsonb:=NEW.report#>'{registrations,created}';
 pairs jsonb;
BEGIN
 NEW.report:=NEW.report-'campaignRegistrations';
 IF jsonb_typeof(replies) IS DISTINCT FROM 'array' OR jsonb_typeof(created) IS DISTINCT FROM 'array'
   OR lo IS NULL OR hi IS NULL OR hi<=lo THEN RETURN NEW; END IF;
 -- 088 already picks the earliest response per account across all batches.
 WITH responders AS MATERIALIZED (
   SELECT t.attempt,l.actor,r.recorded_at,least(hi,l.revoked_at,
     (SELECT min(m.decided_at) FROM public.assistant_marketing_choices m
      WHERE m.binding=l.id AND m.revision>t.revision AND NOT m.enabled)) AS until_at
   FROM jsonb_array_elements_text(replies) key
   JOIN public.assistant_private_recipients t ON t.attempt=key.value::uuid
   JOIN public.assistant_private_batches b ON b.id=t.batch AND b.club_id=NEW.club_id
   JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
   JOIN public.assistant_marketing_choices c ON c.binding=l.id AND c.revision=t.revision
   JOIN public.assistant_private_responses r ON r.attempt=t.attempt
   WHERE t.state='accepted' AND t.finished_at>=lo AND t.finished_at<hi
     AND l.confirmed_at<=t.finished_at AND c.enabled AND c.decided_at<=t.finished_at
     AND r.recorded_at>=t.finished_at AND r.recorded_at<hi
 ), orders AS MATERIALIZED (
   SELECT x.id,x.player_id,x.committed_at FROM jsonb_array_elements_text(created) key
   JOIN public.tournament_registrations x ON x.id=key.value::uuid AND x.club_id=NEW.club_id
   JOIN public.tournaments t ON t.id=x.tournament_id AND t.club_id=x.club_id
   WHERE x.committed_at>=lo AND x.committed_at<hi
 ), matched AS (
   SELECT r.attempt,jsonb_agg(o.id ORDER BY o.committed_at,o.id) AS ids
   FROM responders r JOIN orders o ON o.player_id=r.actor
     AND o.committed_at>r.recorded_at AND o.committed_at<r.until_at
   GROUP BY r.attempt
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('response',attempt,'orders',ids) ORDER BY attempt),'[]'::jsonb)
 INTO pairs FROM matched
 HAVING (SELECT count(DISTINCT actor) FILTER(WHERE recorded_at<until_at) FROM responders)=jsonb_array_length(replies)
   AND (SELECT count(DISTINCT id) FROM orders)=jsonb_array_length(created)
   AND NOT EXISTS(SELECT FROM orders WHERE player_id IS NULL AND committed_at>(SELECT min(recorded_at) FROM responders));
 IF pairs IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('campaignRegistrations',pairs); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_campaign_registrations() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_registrations_campaign BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_campaign_registrations();

-- The internal bot receives counts, never identifiers. Drain dispatchers before replacing the claim.
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_campaign_registrations;
REVOKE ALL ON FUNCTION public.assistant_claim_before_campaign_registrations(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_before_campaign_registrations(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'privateCampaigns' THEN RETURN job; END IF;
 SELECT jsonb_build_object('accounts',jsonb_array_length(d.report->'campaignRegistrations'),
   'orders',count(ref.value),'reentries',count(ref.value) FILTER(WHERE (d.report#>'{registrations,reentries}') ? ref.value))
 INTO summary FROM public.assistant_owner_support_days d
 LEFT JOIN LATERAL jsonb_array_elements(d.report->'campaignRegistrations') pair ON true
 LEFT JOIN LATERAL jsonb_array_elements_text(pair->'orders') ref ON true
 WHERE d.club_id=p_club AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer
   AND d.report ? 'campaignRegistrations'
 GROUP BY d.report->'campaignRegistrations';
 IF summary IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('campaignRegistrations',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
