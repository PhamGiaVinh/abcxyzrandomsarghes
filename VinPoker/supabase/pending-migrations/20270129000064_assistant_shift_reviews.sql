-- Rollback: revoke both RPCs, restore L2 reader in UI, preserve decisions.
BEGIN;
CREATE TABLE public.assistant_shift_reviews(
 proposal_id uuid PRIMARY KEY REFERENCES public.assistant_shift_proposals(id),
 reviewer uuid NOT NULL, decision text NOT NULL CHECK(decision IN ('approved','rejected')),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_shift_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_shift_reviews FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_shift_review_state(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v jsonb; r public.assistant_shift_reviews; allowed boolean;
BEGIN
 v:=public.assistant_shift_proposal(p_club,p_day);
 IF NOT (v ? 'id') THEN RETURN v; END IF;
 SELECT * INTO r FROM public.assistant_shift_reviews WHERE proposal_id=(v->>'id')::uuid;
 SELECT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND
 (owner_id=auth.uid() OR public.is_club_admin(auth.uid(),p_club))) INTO allowed;
 RETURN v||jsonb_build_object('review',to_jsonb(r),'can_review',
   allowed AND r.proposal_id IS NULL AND (v->>'actor')::uuid<>auth.uid()
   AND NOT EXISTS(SELECT FROM public.dealer_schedule_runs WHERE club_id=p_club AND work_date=p_day AND status='published'));
END $$;

CREATE FUNCTION public.assistant_review_shifts(p_club uuid,p_day date,p_id uuid,p_revision integer,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v jsonb;
BEGIN
 PERFORM public.assistant_shift_access(p_club);
 IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') OR p_id IS NULL OR p_day IS NULL OR NOT isfinite(p_day)
 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-shifts:'||p_club::text||':'||(p_day-date '2000-01-01')::text,0));
 v:=public.assistant_shift_review_state(p_club,p_day);
 IF (v->>'id')::uuid IS DISTINCT FROM p_id OR (v->>'revision')::integer IS DISTINCT FROM p_revision
 THEN RAISE EXCEPTION 'stale proposal' USING ERRCODE='40001'; END IF;
 IF (v#>>'{review,reviewer}')::uuid=auth.uid() AND v#>>'{review,decision}'=p_decision THEN RETURN v; END IF;
 IF (v->>'can_review')::boolean IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 INSERT INTO public.assistant_shift_reviews(proposal_id,reviewer,decision) VALUES(p_id,auth.uid(),p_decision);
 RETURN public.assistant_shift_review_state(p_club,p_day);
END $$;
REVOKE ALL ON FUNCTION public.assistant_shift_review_state(uuid,date),public.assistant_review_shifts(uuid,date,uuid,integer,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_shift_review_state(uuid,date),public.assistant_review_shifts(uuid,date,uuid,integer,text)
 TO authenticated;
COMMIT;
