-- Publication already requires all starts in the future. Apply the same cutoff
-- to the decision, including time spent waiting for a concurrent transaction.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE FUNCTION public.assistant_shift_deadline(p_roster jsonb)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN count(*)>0 AND count(*)=count(starts) AND bool_and(isfinite(starts))
   THEN min(starts) END FROM jsonb_to_recordset(p_roster) r(starts timestamptz)
$$;
ALTER FUNCTION public.assistant_shift_review_state(uuid,date) RENAME TO assistant_shift_review_before_deadline;
REVOKE ALL ON FUNCTION public.assistant_shift_review_before_deadline(uuid,date),
 public.assistant_shift_deadline(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_shift_review_state(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE v jsonb; deadline timestamptz; active boolean;
BEGIN
 v:=public.assistant_shift_review_before_deadline(p_club,p_day);
 IF NOT (v ? 'id') THEN RETURN v; END IF;
 deadline:=public.assistant_shift_deadline(v->'roster');
 active:=deadline IS NOT NULL AND deadline>clock_timestamp();
 RETURN v||jsonb_build_object('expires_at',deadline,'expired',NOT active,
   'can_review',active AND (v->>'can_review')::boolean,
   'can_publish',active AND (v->>'can_publish')::boolean);
END $$;
REVOKE ALL ON FUNCTION public.assistant_shift_review_state(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_shift_review_state(uuid,date) TO authenticated;

-- Final check at receipt insertion rolls back even a native writer that
-- crossed the deadline. Replaying a committed receipt never inserts a row.
CREATE FUNCTION public.assistant_check_shift_deadline() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE deadline timestamptz;
BEGIN
 SELECT public.assistant_shift_deadline(roster) INTO deadline
 FROM public.assistant_shift_proposals WHERE id=NEW.proposal_id;
 IF deadline IS NULL OR deadline<=clock_timestamp() THEN RAISE insufficient_privilege; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_check_shift_deadline() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_review_deadline BEFORE INSERT ON public.assistant_shift_reviews
 FOR EACH ROW EXECUTE FUNCTION public.assistant_check_shift_deadline();
CREATE TRIGGER assistant_publication_deadline BEFORE INSERT ON public.assistant_shift_publications
 FOR EACH ROW EXECUTE FUNCTION public.assistant_check_shift_deadline();
COMMIT;
