BEGIN;
DO $$ DECLARE saved spectator_projection_v2.portrait_rollback_v1%ROWTYPE;
BEGIN
 SELECT * INTO STRICT saved FROM spectator_projection_v2.portrait_rollback_v1;
 IF replace(pg_get_functiondef('public.get_public_spectator_projection_source_v2(uuid,text,uuid)'::regprocedure),chr(13),'')<>saved.installed THEN
   RAISE EXCEPTION 'portrait_rollback_drift'; END IF;
 EXECUTE saved.original;
END $$;
DROP TRIGGER tracker_profile_portrait_dirty ON public.profiles;
DROP TRIGGER tracker_member_portrait_dirty ON public.club_members;
DROP TRIGGER tracker_entry_portrait_tables ON public.tournament_entries;
DROP TRIGGER tracker_entry_portrait_ranking ON public.tournament_entries;
DROP FUNCTION spectator_projection_v2.portrait_dirty_v1();
DROP FUNCTION spectator_projection_v2.entry_portrait_v1(uuid,uuid,uuid,integer);
DROP TABLE spectator_projection_v2.portrait_rollback_v1;
COMMIT;
