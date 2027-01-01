-- Roll back by restoring the reader body from 20270129000064. Preserve receipts.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_shift_review_state(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE v jsonb; r public.assistant_shift_reviews; allowed boolean; pub public.assistant_shift_publications;
BEGIN
 v:=public.assistant_shift_proposal(p_club,p_day);
 IF NOT (v ? 'id') THEN RETURN v; END IF;
 SELECT * INTO r FROM public.assistant_shift_reviews WHERE proposal_id=(v->>'id')::uuid;
 SELECT * INTO pub FROM public.assistant_shift_publications WHERE proposal_id=r.proposal_id;
 SELECT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND
 (owner_id=auth.uid() OR public.is_club_admin(auth.uid(),p_club)))
 AND NOT EXISTS(SELECT FROM public.dealer_schedule_runs WHERE club_id=p_club AND work_date=p_day AND status='published')
 AND pub.proposal_id IS NULL AND (v->>'actor')::uuid<>auth.uid() INTO allowed;
 RETURN v||jsonb_build_object('review',to_jsonb(r),'publication',to_jsonb(pub),
 'can_review',allowed AND r.proposal_id IS NULL,
 'can_publish',coalesce(allowed AND r.decision='approved' AND r.reviewer=auth.uid(),false));
END $$;
COMMIT;
