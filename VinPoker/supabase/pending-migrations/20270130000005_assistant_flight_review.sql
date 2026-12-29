-- All unresolved registrations on ended flights at capture, independent of
-- the report's daily creation cohort. No claims about balances or refunds.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_flight_review() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE items jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'registration',r.id,'tour',t.id,'endedAt',f.ended_at,
   'reference',CASE WHEN upper(r.reference_code) ~ '^(VINREG|REENTRY-)[A-Z0-9]{8}$'
                    THEN upper(r.reference_code) END,
   'bot',EXISTS(SELECT FROM public.assistant_registration_quotes q
     JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=r.club_id AND l.actor=r.player_id
     WHERE q.registration_id=r.id AND q.tournament_id=t.id AND q.confirmed_at IS NOT NULL)
 ) ORDER BY f.ended_at,r.id),'[]'::jsonb) INTO items
 FROM public.multi_day_flight_ends_v1 f
 JOIN public.tournaments t ON t.id=f.flight_tournament_id AND t.event_id=f.event_id
   AND t.club_id=f.club_id AND t.phase='flight' AND t.deleted_at IS NULL
 JOIN public.tournament_registrations r ON r.tournament_id=t.id AND r.club_id=t.club_id
 WHERE f.club_id=NEW.club_id AND f.ended_at<=statement_timestamp() AND r.status='pending';
 NEW.report:=jsonb_set(NEW.report,'{flightReview}',jsonb_build_object('asOf',statement_timestamp(),'items',items));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_flight_review() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_flight_review BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_flight_review();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_flight_review;
REVOKE ALL ON FUNCTION public.assistant_claim_before_flight_review(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; items jsonb;
BEGIN
 job:=public.assistant_claim_before_flight_review(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{flightReview,items}' INTO STRICT items FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('flightReview',jsonb_build_object('pending',jsonb_array_length(items),
   'bot',(SELECT count(*) FROM jsonb_array_elements(items) i WHERE i->'bot'='true'::jsonb)));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
