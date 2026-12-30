-- Past first shift and future second shift on a synthetic copy. Roll it back before the race.
BEGIN;
DO $$
DECLARE v public.assistant_shift_proposals; past timestamptz:=clock_timestamp()-interval '1 minute';
 next_id uuid:=gen_random_uuid(); s jsonb;
BEGIN
 SELECT * INTO STRICT v FROM public.assistant_shift_proposals WHERE revision=4;
 INSERT INTO public.assistant_shift_proposals(id,club_id,work_date,revision,actor,solver,params,assignments,roster,zone)
 VALUES(next_id,v.club_id,v.work_date,5,v.actor,v.solver,v.params,v.assignments,
    v.roster||jsonb_build_array(jsonb_build_object('starts',past)),v.zone);
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.assistant_review_shifts(v.club_id,v.work_date,next_id,5,'approved');
   RAISE EXCEPTION 'expired proposal accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 s:=public.assistant_shift_review_state(v.club_id,v.work_date);
 IF s->'review' IS DISTINCT FROM '{"proposal_id":null,"reviewer":null,"decision":null,"reviewed_at":null}'::jsonb
 OR s->'publication' IS DISTINCT FROM '{"proposal_id":null,"publisher":null,"run_id":null,"published_at":null}'::jsonb
 THEN RAISE EXCEPTION 'unexpected absent shift record shape %, %',jsonb_typeof(s->'review'),jsonb_typeof(s->'publication'); END IF;
 IF (s->>'expires_at')::timestamptz IS DISTINCT FROM past OR s->>'expired' IS DISTINCT FROM 'true'
  OR s->>'can_review' IS DISTINCT FROM 'false' OR s->>'can_publish' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'wrong cutoff'; END IF;
 RESET ROLE;
 BEGIN
   INSERT INTO public.assistant_shift_reviews(proposal_id,reviewer,decision)
   VALUES(next_id,'91000000-0000-4000-8000-000000000001','approved');
   RAISE EXCEPTION 'late review receipt';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   INSERT INTO public.assistant_shift_publications(proposal_id,run_id,publisher)
   VALUES(next_id,gen_random_uuid(),'91000000-0000-4000-8000-000000000001');
   RAISE EXCEPTION 'late publication receipt';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT FROM public.assistant_shift_reviews WHERE proposal_id=next_id) THEN RAISE EXCEPTION 'unexpected review'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS first shift deadline, no late approval or publication permission';
