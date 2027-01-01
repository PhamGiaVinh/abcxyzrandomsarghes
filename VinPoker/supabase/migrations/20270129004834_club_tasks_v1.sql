-- Pending. Depends on booking support 4833. No business mutations outside task records.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004834')
 OR to_regprocedure('private.booking_access_v1(uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'task_catalog_drift'; END IF;
END $$;
CREATE VIEW private.task_people_v1 AS
 SELECT id,club_id,user_id,department::text AS dept,full_name FROM public.staff
 WHERE status='active' AND deleted_at IS NULL AND user_id IS NOT NULL
 UNION ALL SELECT id,club_id,user_id,'dealer',full_name FROM public.dealers
 WHERE status='active' AND deleted_at IS NULL AND user_id IS NOT NULL;
CREATE TABLE private.task_lead_v1(
 club_id uuid,member uuid,actor uuid NOT NULL,dept text,owner_id uuid NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(club_id,member,dept)
);
CREATE TABLE private.club_task_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code bigint GENERATED ALWAYS AS IDENTITY,
 club_id uuid NOT NULL,dept text NOT NULL,creator uuid NOT NULL,description text NOT NULL,
 booking uuid,due_at timestamptz,priority text NOT NULL CHECK(priority IN ('normal','high','urgent')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE private.task_history_v1(
 task uuid REFERENCES private.club_task_v1(id),revision int,actor uuid NOT NULL,request uuid NOT NULL,
 member uuid NOT NULL,recipient uuid NOT NULL,action text NOT NULL,state text NOT NULL,evidence text,
 at_time timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(task,revision),UNIQUE(actor,request)
);
CREATE INDEX task_by_club_v1 ON private.club_task_v1(club_id,created_at);
ALTER TABLE private.task_lead_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.club_task_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.task_history_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.task_people_v1,private.task_lead_v1,private.club_task_v1,private.task_history_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.task_manager_v1(c uuid,d text,a uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM public.clubs k WHERE k.id=c AND (k.owner_id=a OR EXISTS(
  SELECT FROM private.task_lead_v1 g JOIN private.task_people_v1 m ON m.club_id=c AND m.id=g.member AND m.user_id=a
  WHERE g.club_id=c AND g.actor=a AND g.dept=d AND g.owner_id=k.owner_id)))
$$;
CREATE FUNCTION private.retire_task_lead_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.user_id,OLD.club_id,OLD.status,OLD.deleted_at)
    IS NOT DISTINCT FROM (NEW.user_id,NEW.club_id,NEW.status,NEW.deleted_at)
    AND (to_jsonb(OLD)->'department') IS NOT DISTINCT FROM (to_jsonb(NEW)->'department') THEN RETURN NULL; END IF;
 DELETE FROM private.task_lead_v1 WHERE club_id=OLD.club_id AND member=OLD.id;
 RETURN NULL;
END $$;
CREATE TRIGGER staff_task_retire_v1 AFTER DELETE OR UPDATE OF user_id,club_id,department,status,deleted_at ON public.staff
 FOR EACH ROW EXECUTE FUNCTION private.retire_task_lead_v1();
CREATE TRIGGER dealer_task_retire_v1 AFTER DELETE OR UPDATE OF user_id,club_id,status,deleted_at ON public.dealers
 FOR EACH ROW EXECUTE FUNCTION private.retire_task_lead_v1();
REVOKE ALL ON FUNCTION private.task_manager_v1(uuid,text,uuid),private.retire_task_lead_v1() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.club_task_lead_v1(p_club uuid,p_member uuid,p_user uuid,p_dept text,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 PERFORM FROM public.clubs WHERE id=p_club AND owner_id=a FOR SHARE;
 IF NOT FOUND OR p_enabled IS NULL THEN RAISE insufficient_privilege; END IF;
 IF p_enabled THEN
  IF NOT EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=p_club AND id=p_member AND user_id=p_user)
   OR NOT EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=p_club AND dept=p_dept) THEN RAISE insufficient_privilege; END IF;
  INSERT INTO private.task_lead_v1(club_id,member,actor,dept,owner_id) VALUES(p_club,p_member,p_user,p_dept,a)
   ON CONFLICT(club_id,member,dept) DO UPDATE SET actor=p_user,owner_id=a,granted_at=clock_timestamp();
 ELSE
  DELETE FROM private.task_lead_v1 WHERE club_id=p_club AND member=p_member AND actor=p_user AND dept=p_dept;
 END IF;
 RETURN true;
END $$;

CREATE FUNCTION public.club_task_create_v1(p_club uuid,p_member uuid,p_description text,p_request uuid,
 p_booking uuid DEFAULT NULL,p_due timestamptz DEFAULT NULL,p_priority text DEFAULT 'normal') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); person private.task_people_v1%ROWTYPE; t uuid;
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_description !~ '[^[:space:]]' OR coalesce(length(btrim(p_description)),0) NOT BETWEEN 1 AND 1000 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(a::text||p_request::text,0));
 SELECT * INTO person FROM private.task_people_v1 WHERE club_id=p_club AND id=p_member;
 IF NOT FOUND OR NOT private.task_manager_v1(p_club,person.dept,a) THEN RAISE insufficient_privilege; END IF;
 IF p_booking IS NOT NULL AND (NOT private.booking_access_v1(p_club,a) OR NOT EXISTS(
  SELECT FROM public.booking_chats b JOIN public.tournaments r ON r.id=b.tournament_id AND r.club_id=b.club_id
  WHERE b.id=p_booking AND b.club_id=p_club AND b.player_id<>a AND b.status='open')) THEN RAISE insufficient_privilege; END IF;
 SELECT h.task INTO t FROM private.task_history_v1 h JOIN private.club_task_v1 k ON k.id=h.task
 WHERE h.actor=a AND h.request=p_request AND h.action='create' AND h.member=p_member AND h.recipient=person.user_id
 AND k.club_id=p_club AND k.booking IS NOT DISTINCT FROM p_booking AND k.description=btrim(p_description)
 AND k.due_at IS NOT DISTINCT FROM p_due AND k.priority=p_priority;
 IF FOUND THEN RETURN t; END IF;
 INSERT INTO private.club_task_v1(club_id,dept,creator,description,booking,due_at,priority)
 VALUES(p_club,person.dept,a,btrim(p_description),p_booking,p_due,p_priority) RETURNING id INTO t;
 INSERT INTO private.task_history_v1(task,revision,actor,request,member,recipient,action,state)
 VALUES(t,1,a,p_request,p_member,person.user_id,'create','assigned');
 RETURN t;
END $$;

CREATE FUNCTION public.club_task_act_v1(p_club uuid,p_task uuid,p_revision int,p_action text,p_request uuid,
 p_member uuid DEFAULT NULL,p_evidence text DEFAULT NULL) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); k private.club_task_v1%ROWTYPE; h private.task_history_v1%ROWTYPE;
 manager boolean; mine boolean; next_state text;
BEGIN
 SELECT * INTO k FROM private.club_task_v1 WHERE id=p_task AND club_id=p_club FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO STRICT h FROM private.task_history_v1 WHERE task=p_task ORDER BY revision DESC LIMIT 1;
 manager:=private.task_manager_v1(p_club,k.dept,a);
 mine:=h.recipient=a AND EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=p_club AND id=h.member AND user_id=a AND dept=k.dept);
 IF NOT manager AND mine IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF p_request IS NULL OR p_revision IS NULL OR (p_action<>'transfer' AND p_member IS NOT NULL)
 OR (p_evidence IS NOT NULL AND (p_action<>'finish' OR length(p_evidence)>500)) THEN RAISE invalid_parameter_value; END IF;
 IF EXISTS(SELECT FROM private.task_history_v1 WHERE task=p_task AND actor=a AND request=p_request AND revision=p_revision+1
  AND action=p_action AND evidence IS NOT DISTINCT FROM p_evidence AND (p_action<>'transfer' OR member=p_member)) THEN RETURN p_revision+1; END IF;
 IF h.revision<>p_revision THEN RAISE serialization_failure; END IF;
 IF manager AND p_action='transfer' AND h.state IN ('assigned','accepted','working','help') THEN
  SELECT id,user_id INTO STRICT h.member,h.recipient FROM private.task_people_v1 WHERE id=p_member AND club_id=p_club AND dept=k.dept;
  next_state:='assigned';
 ELSIF manager AND p_action='verify' AND h.state='finished' THEN next_state:='verified';
 ELSIF manager AND p_action='close' AND h.state='verified' THEN next_state:='closed';
 ELSIF mine THEN
  next_state:=CASE WHEN p_action='accept' AND h.state='assigned' THEN 'accepted'
   WHEN p_action='start' AND h.state='accepted' THEN 'working'
   WHEN p_action='help' AND h.state='working' THEN 'help'
   WHEN p_action='resume' AND h.state='help' THEN 'working'
   WHEN p_action='finish' AND h.state='working' THEN 'finished' END;
 END IF;
 IF next_state IS NULL THEN RAISE insufficient_privilege; END IF;
 INSERT INTO private.task_history_v1(task,revision,actor,request,member,recipient,action,state,evidence)
 VALUES(p_task,h.revision+1,a,p_request,h.member,h.recipient,p_action,next_state,p_evidence);
 RETURN h.revision+1;
END $$;
CREATE FUNCTION public.club_task_clubs_v1() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') FROM public.clubs k
 WHERE k.owner_id=auth.uid() OR EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=k.id AND user_id=auth.uid())
$$;
CREATE FUNCTION public.club_task_board_v1(p_club uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();owner boolean;
BEGIN
 SELECT owner_id=a INTO owner FROM public.clubs WHERE id=p_club;
 IF a IS NULL OR (owner IS NOT TRUE AND NOT EXISTS(SELECT FROM private.task_people_v1 WHERE club_id=p_club AND user_id=a)) THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('club',p_club,'owner',owner,
 'people',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'user',m.user_id,'name',m.full_name,'dept',m.dept,
  'leads',CASE WHEN owner THEN (SELECT coalesce(jsonb_agg(g.dept),'[]') FROM private.task_lead_v1 g WHERE g.member=m.id AND g.actor=m.user_id AND g.club_id=p_club AND g.owner_id=a) ELSE '[]'::jsonb END)
  ORDER BY m.full_name,m.id),'[]') FROM private.task_people_v1 m WHERE m.club_id=p_club AND private.task_manager_v1(p_club,m.dept,a)),
 'tasks',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',k.id,'code',k.code,'description',k.description,'priority',k.priority,
  'due',k.due_at,'dept',k.dept,'member',h.member,'name',m.full_name,'revision',h.revision,'state',h.state,'mine',m.user_id IS NOT DISTINCT FROM a,
  'manager',private.task_manager_v1(p_club,k.dept,a),'history',(SELECT jsonb_agg(jsonb_build_object('action',e.action,'at',e.at_time,
  'actor',e.actor,'evidence',e.evidence) ORDER BY e.revision) FROM private.task_history_v1 e WHERE e.task=k.id))
  ORDER BY k.created_at DESC,k.id),'[]') FROM private.club_task_v1 k
  JOIN LATERAL (SELECT * FROM private.task_history_v1 WHERE task=k.id ORDER BY revision DESC LIMIT 1) h ON true
  LEFT JOIN private.task_people_v1 m ON m.club_id=p_club AND m.id=h.member AND m.user_id=h.recipient AND m.dept=k.dept
  WHERE k.club_id=p_club AND (m.user_id=a OR private.task_manager_v1(p_club,k.dept,a))));
END $$;
REVOKE ALL ON FUNCTION public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text),
 public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text),
 public.club_task_lead_v1(uuid,uuid,uuid,text,boolean),public.club_task_board_v1(uuid),public.club_task_clubs_v1() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text),
 public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text),
 public.club_task_lead_v1(uuid,uuid,uuid,text,boolean),public.club_task_board_v1(uuid),public.club_task_clubs_v1() TO authenticated;
COMMIT;
