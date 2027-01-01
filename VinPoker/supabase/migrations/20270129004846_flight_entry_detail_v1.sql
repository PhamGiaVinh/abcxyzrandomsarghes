-- Pending, after 4831. No storage, writes or settlement of financial results.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004846')
    OR to_regprocedure('public.get_flight_entry_summary_v1(uuid,uuid)') IS NULL
 THEN RAISE EXCEPTION 'entry_detail_catalog'; END IF;
END $$;

CREATE FUNCTION public.get_flight_entry_detail_v1(
 p_club_id uuid, p_tournament_id uuid, p_event_id uuid, p_flight_id uuid,
 p_kind text, p_before_time timestamptz, p_before_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE overview jsonb; result jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS (
   SELECT FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=auth.uid()
 ) THEN RAISE insufficient_privilege USING MESSAGE='entry_detail_unavailable'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('all','first','again')
    OR (p_before_time IS NULL)<>(p_before_id IS NULL)
 THEN RAISE invalid_parameter_value USING MESSAGE='entry_detail_filter'; END IF;
 -- Reuse the authoritative validation for busted source, duplicate, refund and player rules.
 overview:=public.get_flight_entry_summary_v1(p_club_id,p_tournament_id);
 IF (overview->>'eventId')::uuid IS DISTINCT FROM p_event_id OR p_event_id IS NULL
    OR jsonb_typeof(overview->'event') IS DISTINCT FROM 'object'
 THEN RETURN NULL; END IF;

 WITH flights AS (
   SELECT id,name FROM public.tournaments
    WHERE club_id=p_club_id AND event_id=p_event_id AND phase='flight'
 ), buys AS (
   SELECT r.id,r.tournament_id,r.player_id,r.reference_code,r.total_pay,r.created_at,
          r.source_entry_id IS NOT NULL AS again
   FROM flights t JOIN public.tournament_registrations r ON t.id=r.tournament_id
   WHERE r.club_id=p_club_id AND r.status='confirmed' AND r.total_pay>0
     AND NOT EXISTS(SELECT FROM public.cashier_refund_requests f WHERE f.registration_id=r.id AND f.status='paid')
 ), stats AS (
   SELECT f.id,f.name,count(b.id) AS buys,count(b.id) FILTER(WHERE b.again) AS again,
       count(DISTINCT b.player_id) AS players
   FROM flights f LEFT JOIN buys b ON b.tournament_id=f.id GROUP BY f.id,f.name
 ), filtered AS (
   SELECT * FROM buys WHERE (p_flight_id IS NULL OR tournament_id=p_flight_id)
     AND (p_kind='all' OR again=(p_kind='again'))
 ), page AS (
   SELECT * FROM filtered WHERE p_before_time IS NULL OR (created_at,id)<(p_before_time,p_before_id)
   ORDER BY created_at DESC,id DESC LIMIT 26
 )
 SELECT jsonb_build_object(
   'summary',overview,'selected',p_flight_id,'kind',p_kind,
   'flights',(SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'buys',buys,'reentries',again,
     'firstEntries',buys-again,'uniquePlayers',players) ORDER BY name,id) FROM stats),
   'count',(SELECT count(*) FROM filtered),'more',(SELECT count(*)>25 FROM page),
   'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'flight',tournament_id,'code',reference_code,'pay',total_pay::text,'again',again,'created',created_at)
     ORDER BY created_at DESC,id DESC),'[]'::jsonb) FROM
     (SELECT * FROM page ORDER BY created_at DESC,id DESC LIMIT 25) listed)
 ) INTO result
 WHERE (p_flight_id IS NULL OR EXISTS (SELECT FROM flights WHERE id=p_flight_id))
   AND (SELECT count(*) FROM buys)=(overview#>>'{event,buys}')::bigint
   AND (SELECT count(*) FROM buys WHERE again)=(overview#>>'{event,reentries}')::bigint
   AND (SELECT count(DISTINCT player_id) FROM buys)=(overview#>>'{event,uniquePlayers}')::bigint;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_flight_entry_detail_v1(uuid,uuid,uuid,uuid,text,timestamptz,uuid) TO authenticated;
COMMIT;
