-- Pending review. Isolated support workspace. No new permissions on the personal inbox.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004833')
 OR to_regclass('private.booking_agent_v1') IS NOT NULL OR to_regclass('private.booking_event_v1') IS NOT NULL
 THEN RAISE EXCEPTION 'support_catalog_collision'; END IF;
END $$;

CREATE TABLE private.booking_agent_v1(
 club_id uuid NOT NULL, staff_id uuid NOT NULL, actor uuid NOT NULL, granted_by uuid NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(), revoked_at timestamptz, PRIMARY KEY(club_id,staff_id)
);
CREATE TABLE private.booking_event_v1(
 club_id uuid NOT NULL, chat_id uuid NOT NULL, revision bigint NOT NULL,
 action text NOT NULL, state text NOT NULL CHECK(state IN ('new','working','waiting','resolved','closed')),
 assignee uuid, actor uuid NOT NULL, request_id uuid NOT NULL, message_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(chat_id,revision), UNIQUE(actor,request_id)
);
CREATE INDEX booking_reply_v1 ON private.booking_event_v1(message_id) WHERE action='reply';
ALTER TABLE private.booking_agent_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.booking_event_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.booking_agent_v1,private.booking_event_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.booking_access_v1(c uuid,a uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT a IS NOT NULL AND EXISTS(
  SELECT FROM public.clubs k WHERE k.id=c AND (k.owner_id=a OR public.has_role(a,'super_admin') OR EXISTS(
   SELECT FROM private.booking_agent_v1 g JOIN public.staff s ON s.id=g.staff_id AND s.club_id=g.club_id AND s.user_id=g.actor
   WHERE g.club_id=c AND g.actor=a AND g.granted_by=k.owner_id AND g.revoked_at IS NULL AND s.status='active' AND s.deleted_at IS NULL
  )))
$$;
REVOKE ALL ON FUNCTION private.booking_access_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.booking_support_clubs_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',k.id,'name',k.name,'owner',k.owner_id=auth.uid()) ORDER BY k.name,k.id),'[]')
 FROM public.clubs k WHERE private.booking_access_v1(k.id,auth.uid())
$$;

CREATE FUNCTION public.set_booking_agent_v1(p_club uuid,p_staff uuid,p_user uuid,p_enabled boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); target uuid;
BEGIN
 PERFORM FROM public.clubs WHERE id=p_club AND owner_id=a FOR SHARE;
 IF NOT FOUND OR p_enabled IS NULL THEN RAISE insufficient_privilege; END IF;
 IF p_enabled THEN
  SELECT user_id INTO STRICT target FROM public.staff WHERE id=p_staff AND club_id=p_club
    AND user_id=p_user AND status='active' AND deleted_at IS NULL FOR SHARE;
  INSERT INTO private.booking_agent_v1(club_id,staff_id,actor,granted_by) VALUES(p_club,p_staff,target,a)
  ON CONFLICT(club_id,staff_id) DO UPDATE SET actor=excluded.actor,granted_by=a,granted_at=clock_timestamp(),revoked_at=NULL;
 ELSE
  UPDATE private.booking_agent_v1 SET revoked_at=clock_timestamp() WHERE club_id=p_club AND staff_id=p_staff AND actor=p_user AND revoked_at IS NULL;
 END IF;
 RETURN true;
END $$;

-- Permanently retire this grant when the actual employment ends or its linked identity changes.
CREATE FUNCTION private.booking_retire_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.status IS DISTINCT FROM 'active' OR NEW.deleted_at IS NOT NULL
 OR (NEW.club_id,NEW.user_id) IS DISTINCT FROM (OLD.club_id,OLD.user_id) THEN
  UPDATE private.booking_agent_v1 SET revoked_at=clock_timestamp() WHERE staff_id=OLD.id AND club_id=OLD.club_id AND revoked_at IS NULL;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER retire_booking_grant_v1 AFTER DELETE OR UPDATE OF user_id,club_id,status,deleted_at ON public.staff
 FOR EACH ROW EXECUTE FUNCTION private.booking_retire_v1();

CREATE FUNCTION public.booking_support_queue_v1(p_club uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); manager boolean;
BEGIN
 IF NOT private.booking_access_v1(p_club,a) THEN RAISE insufficient_privilege; END IF;
 SELECT owner_id=a INTO manager FROM public.clubs WHERE id=p_club;
 RETURN jsonb_build_object('club',p_club,'owner',manager,
 'agents',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'user',s.user_id,'name',s.full_name,'enabled',g.actor IS NOT NULL) ORDER BY s.full_name,s.id),'[]')
  FROM public.staff s LEFT JOIN private.booking_agent_v1 g ON g.staff_id=s.id AND g.actor=s.user_id AND g.club_id=s.club_id
   AND g.revoked_at IS NULL AND g.granted_by=(SELECT owner_id FROM public.clubs WHERE id=p_club)
  WHERE s.club_id=p_club AND s.user_id IS NOT NULL AND s.deleted_at IS NULL AND s.status='active' AND (manager OR g.actor IS NOT NULL)),
 'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.id,'tour',t.name,'guest',p.display_name,
   'revision',coalesce(e.revision,0),'state',CASE WHEN e.assignee IS NOT NULL AND NOT private.booking_access_v1(p_club,e.assignee)
     AND e.state IN ('working','waiting') THEN 'new' ELSE coalesce(e.state,'new') END,
   'assignee',CASE WHEN private.booking_access_v1(p_club,e.assignee) THEN e.assignee END,
   'mine',coalesce(e.assignee=a,false),'canManage',manager OR public.has_role(a,'super_admin'))
   ORDER BY coalesce(e.created_at,b.updated_at) DESC,b.id),'[]')
  FROM public.booking_chats b JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
   LEFT JOIN public.profiles p ON p.user_id=b.player_id
   LEFT JOIN LATERAL (SELECT * FROM private.booking_event_v1 WHERE chat_id=b.id AND club_id=p_club ORDER BY revision DESC LIMIT 1) e ON true
  WHERE b.club_id=p_club AND b.status='open' AND b.player_id<>a));
END $$;

CREATE FUNCTION public.booking_support_thread_v1(p_club uuid,p_chat uuid,p_before uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT private.booking_access_v1(p_club,auth.uid()) OR NOT EXISTS(
  SELECT FROM public.booking_chats b JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
  WHERE b.club_id=p_club AND b.id=p_chat AND b.status='open' AND b.player_id<>auth.uid()) THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.created_at,page.id),'[]') FROM (
  SELECT m.id,m.kind,m.created_at,
   (SELECT e.request_id FROM private.booking_event_v1 e WHERE e.chat_id=p_chat AND e.actor=auth.uid()
    AND e.action='reply' AND e.message_id=m.id) AS request,m.sender_id=b.player_id AS guest,CASE WHEN m.kind='text' THEN m.content END AS body
  FROM public.chat_messages m JOIN public.booking_chats b ON b.id=m.chat_id WHERE m.chat_id=p_chat AND
  (p_before IS NULL OR (m.created_at,m.id)<(SELECT created_at,id FROM public.chat_messages WHERE chat_id=p_chat AND id=p_before))
  ORDER BY m.created_at DESC,m.id DESC LIMIT 60) page);
END $$;
CREATE FUNCTION public.booking_support_act_v1(p_club uuid,p_chat uuid,p_revision bigint,p_action text,p_request uuid,
 p_target uuid DEFAULT NULL,p_body text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 a uuid:=auth.uid(); b public.booking_chats%ROWTYPE; prev private.booking_event_v1%ROWTYPE;
 replay private.booking_event_v1%ROWTYPE; n bigint; phase text; handler uuid; mid uuid; manager boolean;
BEGIN
 IF NOT private.booking_access_v1(p_club,a) THEN RAISE insufficient_privilege; END IF;
 SELECT c.* INTO b FROM public.booking_chats c JOIN public.tournaments t ON t.id=c.tournament_id AND t.club_id=c.club_id
 WHERE c.id=p_chat AND c.club_id=p_club AND c.player_id<>a AND c.status='open' FOR UPDATE OF c;
 IF NOT FOUND OR NOT private.booking_access_v1(p_club,a) THEN RAISE insufficient_privilege; END IF;
 IF p_request IS NULL OR p_action IS NULL OR p_revision IS NULL OR (p_action<>'transfer' AND p_target IS NOT NULL)
 OR (p_action<>'reply' AND p_body IS NOT NULL) THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO replay FROM private.booking_event_v1 WHERE actor=a AND request_id=p_request;
 IF FOUND THEN
  IF (replay.club_id,replay.chat_id,replay.action,replay.revision) IS DISTINCT FROM (p_club,p_chat,p_action,p_revision+1)
  OR (p_action='transfer' AND replay.assignee IS DISTINCT FROM p_target)
  OR (p_action='reply' AND NOT EXISTS(SELECT FROM public.chat_messages WHERE id=replay.message_id AND content=btrim(p_body)))
  THEN RAISE invalid_parameter_value; END IF;
  RETURN replay.revision;
 END IF;
 SELECT * INTO prev FROM private.booking_event_v1 WHERE chat_id=p_chat AND club_id=p_club ORDER BY revision DESC LIMIT 1;
 n:=coalesce(prev.revision,0);
 IF p_revision<>n THEN RAISE serialization_failure USING MESSAGE='booking_changed'; END IF;
 phase:=coalesce(prev.state,'new'); handler:=prev.assignee;
 SELECT owner_id=a OR public.has_role(a,'super_admin') INTO manager FROM public.clubs WHERE id=p_club;
 IF phase IN ('working','waiting') AND NOT private.booking_access_v1(p_club,handler) THEN phase:='new';handler:=NULL; END IF;
 IF p_action='claim' AND phase='new' THEN phase:='working';handler:=a;
 ELSIF handler IS DISTINCT FROM a AND manager IS NOT TRUE THEN RAISE insufficient_privilege;
 ELSIF p_action='transfer' AND phase IN ('working','waiting') THEN
  IF p_target=handler OR p_target=b.player_id OR NOT private.booking_access_v1(p_club,p_target)
   OR NOT EXISTS(SELECT FROM private.booking_agent_v1 WHERE actor=p_target AND club_id=p_club AND revoked_at IS NULL)
   THEN RAISE insufficient_privilege; END IF;
  handler:=p_target;phase:='working';
 ELSIF p_action='wait' AND phase='working' THEN phase:='waiting';
 ELSIF p_action='resume' AND phase IN ('waiting','resolved','closed') THEN phase:='working'; handler:=a;
 ELSIF p_action='resolve' AND phase IN ('working','waiting') THEN phase:='resolved';
 ELSIF p_action='close' AND phase='resolved' THEN phase:='closed';
 ELSIF p_action='reply' AND phase IN ('working','waiting') AND handler=a AND length(btrim(p_body)) BETWEEN 1 AND 2000 THEN
  INSERT INTO public.chat_messages(chat_id,sender_id,kind,content) VALUES(p_chat,a,'text',btrim(p_body)) RETURNING id INTO mid;
  phase:='working';
 ELSE RAISE invalid_parameter_value USING MESSAGE='invalid_support_transition'; END IF;
 INSERT INTO private.booking_event_v1(club_id,chat_id,revision,action,state,assignee,actor,request_id,message_id)
 VALUES(p_club,p_chat,n+1,p_action,phase,handler,a,p_request,mid);
 RETURN n+1;
END $$;

-- A guest reply arriving while an agent is resolving must invalidate the stale revision.
CREATE FUNCTION private.booking_guest_reply_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.booking_chats%ROWTYPE; prev private.booking_event_v1%ROWTYPE; next_handler uuid;
BEGIN
 SELECT * INTO b FROM public.booking_chats WHERE id=NEW.chat_id AND player_id=NEW.sender_id AND status='open' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO prev FROM private.booking_event_v1 WHERE chat_id=b.id AND club_id=b.club_id ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF prev.state IN ('working','waiting') AND private.booking_access_v1(b.club_id,prev.assignee) THEN next_handler:=prev.assignee; END IF;
 INSERT INTO private.booking_event_v1(club_id,chat_id,revision,action,state,assignee,actor,request_id,message_id)
 VALUES(b.club_id,b.id,prev.revision+1,'guest',CASE WHEN next_handler IS NULL THEN 'new' ELSE 'working' END,
 next_handler,NEW.sender_id,gen_random_uuid(),NEW.id);
 RETURN NULL;
END $$;
CREATE TRIGGER booking_guest_reply_v1 AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION private.booking_guest_reply_v1();
REVOKE ALL ON FUNCTION private.booking_guest_reply_v1(),private.booking_retire_v1() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.booking_support_clubs_v1(),
 public.set_booking_agent_v1(uuid,uuid,uuid,boolean),
 public.booking_support_queue_v1(uuid),
 public.booking_support_thread_v1(uuid,uuid,uuid),
 public.booking_support_act_v1(uuid,uuid,bigint,text,uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_support_clubs_v1(),
 public.set_booking_agent_v1(uuid,uuid,uuid,boolean),
 public.booking_support_queue_v1(uuid),
 public.booking_support_thread_v1(uuid,uuid,uuid),
 public.booking_support_act_v1(uuid,uuid,bigint,text,uuid,uuid,text) TO authenticated;
COMMIT;
