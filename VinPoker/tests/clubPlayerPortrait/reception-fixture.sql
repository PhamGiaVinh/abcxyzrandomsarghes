-- TEST ONLY: existing minimal portrait fixture plus the actual staff-row contract.
CREATE TABLE public.club_reception_staff (
 club_id uuid NOT NULL REFERENCES public.clubs(id),user_id uuid NOT NULL REFERENCES auth.users(id),
 enabled boolean NOT NULL,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(club_id,user_id)
);
ALTER TABLE public.club_reception_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_reception_staff FROM PUBLIC,anon,authenticated,service_role;

-- Observe only role labels and booleans, never credentials/JWT/session IDs.
CREATE TABLE floor_private.reception_storage_probe (
 event text,sql_role text,jwt_role text,has_session_claim boolean,uid_matches_owner boolean,has_metadata boolean
);
ALTER TABLE floor_private.reception_storage_probe ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.reception_storage_probe FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.reception_storage_probe_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 INSERT INTO floor_private.reception_storage_probe VALUES(TG_OP,current_setting('role',true),auth.jwt()->>'role',
  auth.jwt()->>'session_id' IS NOT NULL,NEW.owner_id=auth.uid()::text,NEW.metadata->>'mimetype' IS NOT NULL);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION floor_private.reception_storage_probe_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER reception_storage_probe AFTER INSERT OR UPDATE ON storage.objects
 FOR EACH ROW WHEN (NEW.bucket_id='club-player-portraits') EXECUTE FUNCTION floor_private.reception_storage_probe_v1();
