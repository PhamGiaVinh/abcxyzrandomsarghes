-- Pending. Read receipts here never acknowledge physical arrival or change an assignment.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004845')
   OR to_regprocedure('public.dealer_get_table_arrivals_v1(uuid)') IS NULL
   OR NOT has_function_privilege('authenticated','public.dealer_get_table_arrivals_v1(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'dealer_notice_catalog'; END IF;
END $$;

CREATE TABLE private.dealer_dispatch_reads_v1 (
 actor uuid NOT NULL, club_id uuid NOT NULL, dealer_id uuid NOT NULL,
 assignment_id uuid NOT NULL, table_session_id uuid NOT NULL, attendance_id uuid NOT NULL,
 dispatch_at timestamptz NOT NULL, incoming boolean NOT NULL,
 seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(actor,club_id,dealer_id,assignment_id,table_session_id,attendance_id,dispatch_at,incoming)
);
ALTER TABLE private.dealer_dispatch_reads_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.dealer_dispatch_reads_v1 FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.dealer_dispatch_notices_v1(p_club uuid,p_dealer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid:=auth.uid();
BEGIN
 IF actor_id IS NULL OR NOT EXISTS (
   SELECT FROM public.dealers d WHERE d.id=p_dealer AND d.user_id=actor_id AND d.club_id=p_club
    AND d.status='active' AND d.deleted_at IS NULL
 ) THEN RAISE insufficient_privilege USING MESSAGE='notice_unavailable'; END IF;
 RETURN jsonb_build_object('actor',actor_id,'club',p_club,'dealer',p_dealer,'rows',(
   SELECT coalesce(jsonb_agg(jsonb_build_object(
     'assignment',a.assignment_id,'session',a.table_session_id,'attendance',a.attendance_id,
     'table',a.table_name,'tournament',t.name,'dispatched',a.dispatch_at,'incoming',a.incoming,
     'seen',r.seen_at) ORDER BY a.incoming,a.dispatch_at,a.assignment_id),'[]'::jsonb)
   FROM jsonb_to_recordset(public.dealer_get_table_arrivals_v1(p_dealer)) AS a(
     assignment_id uuid, table_session_id uuid, attendance_id uuid, table_name text,
     dispatch_at timestamptz, incoming boolean)
   JOIN public.table_sessions s ON s.id=a.table_session_id AND s.club_id=p_club AND s.closed_at IS NULL
   LEFT JOIN public.tournaments t ON t.id=s.tournament_id AND t.club_id=p_club AND t.deleted_at IS NULL
   LEFT JOIN private.dealer_dispatch_reads_v1 r ON r.actor=actor_id AND r.club_id=p_club AND r.dealer_id=p_dealer
     AND r.assignment_id=a.assignment_id AND r.table_session_id=a.table_session_id
     AND r.attendance_id=a.attendance_id AND r.dispatch_at=a.dispatch_at AND r.incoming=a.incoming
 ));
END $$;

CREATE FUNCTION public.dealer_dispatch_seen_v1(p_club uuid,p_dealer uuid,p_assignment uuid,
 p_session uuid,p_attendance uuid,p_dispatched timestamptz,p_incoming boolean)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_id uuid:=auth.uid(); recorded timestamptz;
BEGIN
 IF NOT EXISTS (
    SELECT FROM jsonb_to_recordset(public.dealer_dispatch_notices_v1(p_club,p_dealer)->'rows') AS n(
      assignment uuid, "session" uuid, attendance uuid, dispatched timestamptz, incoming boolean)
    WHERE n.assignment=p_assignment AND n."session"=p_session AND n.attendance=p_attendance
      AND n.dispatched=p_dispatched AND n.incoming=p_incoming
 ) THEN RAISE insufficient_privilege USING MESSAGE='notice_unavailable'; END IF;
 INSERT INTO private.dealer_dispatch_reads_v1
   (actor,club_id,dealer_id,assignment_id,table_session_id,attendance_id,dispatch_at,incoming)
 VALUES(actor_id,p_club,p_dealer,p_assignment,p_session,p_attendance,p_dispatched,p_incoming)
 ON CONFLICT DO NOTHING;
 SELECT seen_at INTO STRICT recorded FROM private.dealer_dispatch_reads_v1
 WHERE actor=actor_id AND club_id=p_club AND dealer_id=p_dealer AND assignment_id=p_assignment
   AND table_session_id=p_session AND attendance_id=p_attendance AND dispatch_at=p_dispatched AND incoming=p_incoming;
 RETURN recorded;
END $$;
REVOKE ALL ON FUNCTION public.dealer_dispatch_notices_v1(uuid,uuid),
 public.dealer_dispatch_seen_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dealer_dispatch_notices_v1(uuid,uuid),
 public.dealer_dispatch_seen_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,boolean) TO authenticated;
COMMIT;
