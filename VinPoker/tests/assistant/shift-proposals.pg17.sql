\i tests/assistant/staff-shifts.pg17.sql
ALTER TABLE public.dealers ADD COLUMN full_name text DEFAULT 'Test Dealer';
CREATE TABLE public.dealer_shift_templates(id uuid PRIMARY KEY, club_id uuid,label text,active boolean,
 scheduled_start_at timestamptz,scheduled_end_at timestamptz);
CREATE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_club_dealer_control(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT $1='91000000-0000-4000-8000-000000000003' AND $2='92000000-0000-4000-8000-000000000001'
$$;
\i supabase/migrations/20270129000063_assistant_shift_proposals.sql
\i supabase/migrations/20270129000064_assistant_shift_reviews.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 planner uuid:='91000000-0000-4000-8000-000000000003'; dealer uuid; template uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); day0 date; zone_name text; starts timestamptz; ends timestamptz;
 items jsonb; v jsonb; count_before integer;
BEGIN
 INSERT INTO auth.users(id) VALUES(planner);
 SELECT timezone INTO STRICT zone_name FROM public.club_settings WHERE club_id=a;
 day0:=(now() AT TIME ZONE zone_name)::date+2;
 starts:=(day0+time '21:00') AT TIME ZONE zone_name;
 ends:=(day0+1+time '03:00') AT TIME ZONE zone_name;
 SELECT id INTO STRICT dealer FROM public.dealers WHERE club_id=a;
 SELECT count(*) INTO count_before FROM public.dealer_shift_assignments;
 INSERT INTO public.dealer_shift_templates VALUES(template,a,'Night',true,starts-interval '1 day',ends-interval '1 day');
 items:=jsonb_build_array(jsonb_build_object('dealer_id',dealer,'template_id',template,'role','Dealer',
 'scheduled_start_at',starts,'scheduled_end_at',ends));
 IF has_function_privilege('service_role','public.assistant_propose_shifts(uuid,date,text,jsonb,jsonb,integer,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'bot writer'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_shift_proposal(a,day0); RAISE EXCEPTION 'dealer read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 BEGIN PERFORM public.assistant_shift_proposal(b,day0); RAISE EXCEPTION 'other club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.assistant_shift_proposal(a,day0)->>'revision' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'empty'; END IF;
 BEGIN PERFORM public.assistant_propose_shifts(a,day0,'test','{}',items||items,0,req); RAISE EXCEPTION 'duplicate';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.assistant_propose_shifts(a,day0,'test','{}',jsonb_set(items,'{0,scheduled_end_at}',to_jsonb(ends+interval '1 hour')),0,req);
 RAISE EXCEPTION 'wrong window'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 v:=public.assistant_propose_shifts(a,day0,'test','{}',items,0,req);
 IF v#>>'{roster,0,label}' IS DISTINCT FROM 'Night' OR v->>'revision' IS DISTINCT FROM '1' OR v->>'actor' IS DISTINCT FROM planner::text
 OR public.assistant_propose_shifts(a,day0,'test','{}',items,0,req) IS DISTINCT FROM v THEN RAISE EXCEPTION 'replay'; END IF;
 BEGIN PERFORM public.assistant_propose_shifts(a,day0,'changed','{}',items,0,req); RAISE EXCEPTION 'changed request';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.assistant_propose_shifts(a,day0,'test','{}',items,0,gen_random_uuid()); RAISE EXCEPTION 'stale';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_shift_proposal(a,day0) IS DISTINCT FROM v THEN RAISE EXCEPTION 'owner read'; END IF;
 v:=public.assistant_review_shifts(a,day0,req,1,'approved');
 IF v#>>'{review,decision}' IS DISTINCT FROM 'approved' OR public.assistant_review_shifts(a,day0,req,1,'approved') IS DISTINCT FROM v
 THEN RAISE EXCEPTION 'review replay'; END IF;
 BEGIN PERFORM public.assistant_review_shifts(a,day0,req,1,'rejected'); RAISE EXCEPTION 'overwrite';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 v:=public.assistant_propose_shifts(a,day0,'test2','{}',items,1,gen_random_uuid());
 BEGIN PERFORM public.assistant_review_shifts(a,day0,req,1,'approved'); RAISE EXCEPTION 'stale';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.assistant_review_shifts(a,day0,(v->>'id')::uuid,2,'approved'); RAISE EXCEPTION 'self';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 BEGIN PERFORM public.assistant_review_shifts(a,day0,(v->>'id')::uuid,2,'approved'); RAISE EXCEPTION 'planner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 req:=gen_random_uuid();
 PERFORM public.assistant_propose_shifts(a,day0,'test3','{}',items,2,req);
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_review_shifts(a,day0,req,3,'rejected')#>>'{review,decision}' IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'reject'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_shift_proposals)<>3
 OR (SELECT count(*) FROM public.dealer_shift_assignments)<>count_before
 OR EXISTS(SELECT FROM public.dealer_schedule_runs WHERE work_date=day0)
 THEN RAISE EXCEPTION 'proposal affected live schedule'; END IF;
 INSERT INTO public.dealer_schedule_runs VALUES(gen_random_uuid(),a,day0,'published',now());
 BEGIN PERFORM public.assistant_propose_shifts(a,day0,'test','{}',items,3,gen_random_uuid()); RAISE EXCEPTION 'published';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
SELECT 'PASS overnight proposals, scope, replay, duplicate, stale revision, preserved history and publication separation';

-- Competing manager sessions on revision 4. Restore the previously empty operational day.
DELETE FROM public.dealer_schedule_runs WHERE work_date=(SELECT work_date FROM public.assistant_shift_proposals WHERE revision=3)
 AND club_id=(SELECT club_id FROM public.assistant_shift_proposals WHERE revision=3);
CREATE OR REPLACE FUNCTION public.is_club_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT $1='91000000-0000-4000-8000-000000000004' AND $2='92000000-0000-4000-8000-000000000001'
$$;
DO $$
DECLARE v public.assistant_shift_proposals;
BEGIN
 SELECT * INTO STRICT v FROM public.assistant_shift_proposals WHERE revision=3;
 PERFORM set_config('request.jwt.claim.sub',v.actor::text,true);
 PERFORM public.assistant_propose_shifts(v.club_id,v.work_date,v.solver,v.params,v.assignments,3,gen_random_uuid());
END $$;
