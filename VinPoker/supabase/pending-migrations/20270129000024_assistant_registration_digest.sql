-- Disable the trigger to stop collection. Never rewrite earlier snapshots.
BEGIN;
CREATE INDEX assistant_registration_day ON public.tournament_registrations(club_id,committed_at,id);
CREATE FUNCTION public.assistant_snapshot_registrations() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; summary jsonb;
BEGIN
 WITH cohort AS MATERIALIZED (
 SELECT r.id,r.committed_at,r.total_pay,r.source_entry_id IS NOT NULL AS reentry,
 row_number() OVER(PARTITION BY r.player_id ORDER BY r.committed_at,r.id) AS ordinal,
 r.player_id IS NOT NULL AS identified,l.id IS NOT NULL AS via_bot,r.tournament_id
 FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
 LEFT JOIN public.assistant_registration_quotes q ON q.registration_id=r.id
 AND q.tournament_id=r.tournament_id AND q.confirmed_at<hi
 LEFT JOIN public.assistant_links l ON l.id=q.binding AND l.actor=r.player_id AND l.club_id=r.club_id
 WHERE r.club_id=NEW.club_id AND r.committed_at>=lo AND r.committed_at<hi
 ), movements AS MATERIALIZED (
 SELECT m.id,m.registration_id,m.applied_amount FROM cohort c JOIN public.cashier_buyin_movements m
 ON m.registration_id=c.id AND m.tournament_id=c.tournament_id AND m.club_id=NEW.club_id
 WHERE m.direction='in' AND m.purpose='buyin' AND m.created_at<hi
 ), totals AS (
 SELECT registration_id,sum(applied_amount) AS paid FROM movements GROUP BY registration_id
 )
 SELECT jsonb_build_object(
 'created',coalesce(jsonb_agg(c.id ORDER BY committed_at,c.id),'[]'),
 'players',coalesce(jsonb_agg(c.id ORDER BY c.id) FILTER(WHERE ordinal=1 AND identified),'[]'),
 'bot',coalesce(jsonb_agg(c.id ORDER BY c.id) FILTER(WHERE via_bot),'[]'),
 'reentries',coalesce(jsonb_agg(c.id ORDER BY c.id) FILTER(WHERE reentry),'[]'),
 'paid',coalesce(jsonb_agg(c.id ORDER BY c.id) FILTER(WHERE total_pay>0 AND paid=total_pay),'[]'),
 'movements',coalesce((SELECT jsonb_agg(id ORDER BY id) FROM movements),'[]'))
 INTO summary FROM cohort c LEFT JOIN totals ON registration_id=c.id;
 NEW.report:=NEW.report||jsonb_build_object('registrations',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_registrations() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_registrations BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_registrations();

-- Keep the existing atomic delivery claim and return only aggregate counts.
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_support_revision;
REVOKE ALL ON FUNCTION public.assistant_claim_support_revision(uuid,bigint) FROM service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_support_revision(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'registrations' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 RETURN job||jsonb_build_object('orders',jsonb_array_length(summary->'created'),
 'players',jsonb_array_length(summary->'players'),'botOrders',jsonb_array_length(summary->'bot'),
 'reentries',jsonb_array_length(summary->'reentries'),'paidOrders',jsonb_array_length(summary->'paid'));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
