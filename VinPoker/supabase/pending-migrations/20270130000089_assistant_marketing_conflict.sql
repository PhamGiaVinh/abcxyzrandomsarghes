-- Preserve ACL and revision checks. A stale user choice cannot succeed by retrying the same request.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_marketing_choice(uuid,uuid,integer,boolean)'::regprocedure)
     IS DISTINCT FROM 'e11e152cb76193617f0bef441453fe1f16da7934e30d73ac0d090fd372173619'
 THEN RAISE EXCEPTION 'marketing preference definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_marketing_choice(p_club uuid,p_binding uuid,p_expected integer,p_enabled boolean)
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
   IF p_expected IS DISTINCT FROM rev THEN RAISE SQLSTATE 'PT409' USING MESSAGE='Marketing preference changed. Read the current revision.'; END IF;
   IF current_choice<>p_enabled THEN
     rev:=rev+1;
     INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version)
     VALUES(p_binding,rev,p_enabled,1);
     current_choice:=p_enabled;
   END IF;
 END IF;
 RETURN jsonb_build_object('revision',rev,'enabled',current_choice);
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
