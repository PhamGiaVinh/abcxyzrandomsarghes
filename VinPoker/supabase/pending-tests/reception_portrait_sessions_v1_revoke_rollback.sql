-- Exact reviewed recovery only: disable editors first; preserve all records/objects.
BEGIN;
DO $$ BEGIN
 IF current_user<>'postgres' OR (SELECT count(*) FROM pg_proc p WHERE pg_get_userbyid(p.proowner)='postgres' AND (
   (p.oid=to_regprocedure('floor_private.club_portrait_staff(uuid,uuid)') AND p.prosecdef=false AND md5(p.prosrc)='7e3c0faeaa93f34d7009a8722f8001ca') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_session_current_v1(uuid)') AND p.prosecdef=true AND md5(p.prosrc)='ab9167d7203d20a4c04350efe9401361') OR
   (p.oid=to_regprocedure('public.club_player_portrait_v1(jsonb,text,uuid,uuid)') AND p.prosecdef=true AND md5(p.prosrc)='4b2fa1b6fbc01d8e76b0a8a895209b47') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_upload_allowed(text)') AND p.prosecdef=true AND md5(p.prosrc)='d873489ac483e92cdf22a937b0ffa3d1') OR
   (p.oid=to_regprocedure('floor_private.commit_club_portrait_object()') AND p.prosecdef=true AND md5(p.prosrc)='b444cc533fcdf00a887d557b044f834d')))<>5
 THEN RAISE EXCEPTION 'reception_portrait_recovery_source_mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Keep the RLS predicate callable: it returns false once the public API is revoked.
-- Revoking its EXECUTE while Storage policies still call it breaks policy evaluation.
-- The captured-session guard observes the RPC revoke and rejects pending commits.
-- Keep current/historical thumbnails, capture metadata, triggers and hand URLs.
COMMIT;
