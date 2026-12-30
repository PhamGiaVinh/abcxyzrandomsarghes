-- Read-only owner dashboard. Live paid entries, never a closing snapshot.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE FUNCTION public.get_flight_entry_summary_v1(p_club_id uuid,p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ev uuid; result jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=auth.uid())
 THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT t.event_id INTO ev FROM public.tournaments t
 WHERE t.id=p_tournament_id AND t.club_id=p_club_id AND t.phase='flight';
 IF ev IS NULL THEN RETURN NULL; END IF;
 WITH buys AS (
  SELECT r.id,r.tournament_id,r.player_id,r.source_entry_id,
    (r.club_id IS DISTINCT FROM p_club_id OR r.player_id IS NULL OR r.total_pay IS NULL
     OR r.total_pay<0 OR (r.source_entry_id IS NULL AND coalesce(r.reference_code,'') ILIKE 'REENTRY%')
     OR (r.source_entry_id IS NOT NULL AND origin.id IS NULL)) AS invalid
  FROM public.tournaments t JOIN public.tournament_registrations r ON r.tournament_id=t.id
  LEFT JOIN public.tournament_entries origin ON origin.id=r.source_entry_id AND origin.player_id=r.player_id
      AND origin.tournament_id=r.tournament_id AND origin.status='busted'
  WHERE t.club_id=p_club_id AND t.event_id=ev AND t.phase='flight'
    AND r.status='confirmed' AND r.total_pay IS DISTINCT FROM 0
    AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id AND f.status='paid')
 ), checked AS (
  SELECT *, count(*) OVER (PARTITION BY tournament_id,player_id,source_entry_id)>1 AS duplicate
  FROM buys
 ), totals AS (
  SELECT scope,CASE WHEN bool_or(b.invalid OR b.duplicate) THEN NULL ELSE
    jsonb_build_object('buys',count(b.id),'firstEntries',count(b.id) FILTER(WHERE b.source_entry_id IS NULL),
      'reentries',count(b.source_entry_id),'uniquePlayers',count(DISTINCT b.player_id)) END AS summary
  FROM (VALUES ('flight'),('event')) s(scope)
  LEFT JOIN checked b ON scope='event' OR b.tournament_id=p_tournament_id GROUP BY scope
 )
 SELECT jsonb_build_object('clubId',p_club_id,'tournamentId',p_tournament_id,'eventId',ev,
    'asOf',statement_timestamp()) || jsonb_object_agg(scope,summary) INTO result FROM totals;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.get_flight_entry_summary_v1(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_flight_entry_summary_v1(uuid,uuid) TO authenticated;
COMMIT;
