-- Rollback: stop private campaign workers, revoke the preference RPC, retain consent history.
BEGIN;
CREATE TABLE public.assistant_marketing_choices(
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 revision integer NOT NULL CHECK(revision>0),
 enabled boolean NOT NULL,
 notice_version integer NOT NULL CHECK(notice_version>0),
 decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(binding,revision)
);
ALTER TABLE public.assistant_marketing_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_marketing_choices FROM PUBLIC,anon,authenticated,service_role;

-- The link row serializes preference changes, unlink and the final send check.
CREATE FUNCTION public.assistant_marketing_choice(p_club uuid,p_binding uuid,p_expected integer,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rev integer; current_choice boolean; active boolean;
BEGIN
 SELECT c.status='approved' INTO active FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.club_id=p_club AND l.id=p_binding AND l.actor=auth.uid() AND l.confirmed_at IS NOT NULL
 AND l.revoked_at IS NULL AND l.bot IS NOT NULL AND l.chat IS NOT NULL FOR UPDATE OF l FOR SHARE OF c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT revision,enabled INTO rev,current_choice FROM public.assistant_marketing_choices
 WHERE binding=p_binding ORDER BY revision DESC LIMIT 1;
 rev:=coalesce(rev,0);
 current_choice:=coalesce(current_choice,false);
 IF p_enabled IS NOT NULL THEN
   IF p_enabled AND active IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
   IF p_expected IS DISTINCT FROM rev THEN RAISE serialization_failure; END IF;
   IF current_choice<>p_enabled THEN
     rev:=rev+1;
     INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version)
     VALUES(p_binding,rev,p_enabled,1);
     current_choice:=p_enabled;
   END IF;
 END IF;
 RETURN jsonb_build_object('revision',rev,'enabled',current_choice);
END $$;
REVOKE ALL ON FUNCTION public.assistant_marketing_choice(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_marketing_choice(uuid,uuid,integer,boolean) TO authenticated;

-- A queued recipient must still match the exact consent revision at claim time.
CREATE FUNCTION public.assistant_marketing_allowed(p_club uuid,p_binding uuid,p_revision integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.id=p_binding AND l.club_id=p_club AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 AND c.status='approved' FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN coalesce((SELECT enabled AND revision=p_revision AND notice_version=1
 FROM public.assistant_marketing_choices WHERE binding=p_binding ORDER BY revision DESC LIMIT 1),false);
END $$;
REVOKE ALL ON FUNCTION public.assistant_marketing_allowed(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
