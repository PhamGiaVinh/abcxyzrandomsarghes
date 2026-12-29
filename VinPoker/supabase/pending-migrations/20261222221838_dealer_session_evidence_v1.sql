-- Pending CRITICAL. No backfill. Apply only to the reviewed 022 worker.
-- Rollback before reader activation: drop the two triggers below, retain facts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
 IF current_user <> 'postgres' OR md5(replace(pg_get_functiondef(
   'public.worker_assign_dealer_to_session_v1(uuid,uuid,uuid,uuid,timestamptz,text)'::regprocedure),
   chr(13),'')) IS DISTINCT FROM 'f69e7e1da758389192a74654ce7eaba1'
 THEN RAISE EXCEPTION 'dealer_session_worker_drift'; END IF;
END $guard$;

CREATE TABLE floor_private.dealer_session_evidence_v1 (
 assignment_id uuid NOT NULL,
 event text NOT NULL CHECK (event IN ('assigned','completed')),
 club_id uuid NOT NULL,
 dealer_id uuid NOT NULL,
 attendance_id uuid NOT NULL,
 table_id uuid NOT NULL,
 table_session_id uuid NOT NULL,
 tournament_id uuid NOT NULL,
 assigned_at timestamptz NOT NULL,
 released_at timestamptz,
 version bigint NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (assignment_id,event),
 CHECK ((event='assigned' AND released_at IS NULL AND version=0)
     OR (event='completed' AND released_at IS NOT NULL AND released_at>=assigned_at AND version=1))
);
ALTER TABLE floor_private.dealer_session_evidence_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.dealer_session_evidence_v1 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION floor_private.record_dealer_session_evidence_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF TG_RELID='floor_private.dealer_initial_assign_receipts'::regclass THEN
  -- Only an initial receipt for a fresh, live tournament binding proves entry.
  INSERT INTO floor_private.dealer_session_evidence_v1
   (assignment_id,event,club_id,dealer_id,attendance_id,table_id,table_session_id,tournament_id,assigned_at,version)
  SELECT a.id,'assigned',a.club_id,a.dealer_id,a.attendance_id,a.table_id,s.id,s.tournament_id,a.assigned_at,a.version
  FROM public.dealer_assignments a
  JOIN public.table_sessions s ON s.id=a.table_session_id AND s.club_id=a.club_id AND s.game_table_id=a.table_id
  JOIN public.dealer_attendance h ON h.id=a.attendance_id AND h.dealer_id=a.dealer_id
  JOIN public.dealers d ON d.id=h.dealer_id AND d.club_id=a.club_id
  JOIN public.tournaments t ON t.id=s.tournament_id AND t.club_id=a.club_id
  WHERE a.id=(NEW.result->>'assignment_id')::uuid AND a.idempotency_key=NEW.request_key
   AND NEW.payload @> jsonb_build_object('club',a.club_id,'table',a.table_id,'session',s.id,'attendance',h.id)
   AND s.session_type='tournament' AND s.closed_at IS NULL AND s.opened_at<=a.assigned_at
   AND a.status='assigned' AND a.released_at IS NULL AND a.version=0
   AND a.assigned_at=NEW.created_at AND NEW.created_at=transaction_timestamp();
 ELSIF TG_RELID='public.dealer_assignments'::regclass THEN
  -- A later reassignment, edit or version gap cannot count as a direct close.
  INSERT INTO floor_private.dealer_session_evidence_v1
   (assignment_id,event,club_id,dealer_id,attendance_id,table_id,table_session_id,tournament_id,assigned_at,released_at,version)
  SELECT e.assignment_id,'completed',e.club_id,e.dealer_id,e.attendance_id,e.table_id,e.table_session_id,
         e.tournament_id,e.assigned_at,NEW.released_at,NEW.version
  FROM floor_private.dealer_session_evidence_v1 e
  WHERE e.assignment_id=NEW.id AND e.event='assigned'
   AND (e.club_id,e.dealer_id,e.attendance_id,e.table_id,e.table_session_id,e.assigned_at)
     =(NEW.club_id,NEW.dealer_id,NEW.attendance_id,NEW.table_id,NEW.table_session_id,NEW.assigned_at)
   AND NEW.released_at BETWEEN e.assigned_at AND clock_timestamp();
 END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION floor_private.record_dealer_session_evidence_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER dealer_session_entry_v1 AFTER INSERT ON floor_private.dealer_initial_assign_receipts
 FOR EACH ROW WHEN (NEW.result->>'outcome'='ok')
 EXECUTE FUNCTION floor_private.record_dealer_session_evidence_v1();
CREATE TRIGGER dealer_session_exit_v1 AFTER UPDATE ON public.dealer_assignments
 FOR EACH ROW WHEN (OLD.status='assigned' AND NEW.status='completed' AND OLD.version=0 AND NEW.version=1
   AND OLD.id=NEW.id AND OLD.released_at IS NULL AND NEW.released_at IS NOT NULL)
 EXECUTE FUNCTION floor_private.record_dealer_session_evidence_v1();
COMMIT;
