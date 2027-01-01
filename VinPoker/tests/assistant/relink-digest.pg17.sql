\i tests/assistant/booking-owner-http.pg17.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000038_assistant_journey_help.sql
\i supabase/pending-migrations/20270129000039_assistant_journey_reply_binding.sql
\i supabase/pending-migrations/20270129000040_assistant_journey_case_rotation.sql
\i supabase/pending-migrations/20270129000041_assistant_relink_digest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; t uuid; snap public.assistant_owner_support_days; v jsonb;
BEGIN
 SELECT * INTO STRICT snap FROM public.assistant_owner_support_days WHERE club_id=a AND revision=2;
 IF snap.report ? 'closedForRelink' THEN RAISE EXCEPTION 'rewrote history'; END IF;
 UPDATE public.assistant_support_cases SET closed_for_relink=true,closed_at=(snap.report->>'start')::timestamptz
 WHERE club_id=a AND decision_key='411:2' RETURNING id INTO STRICT t;
 v:=jsonb_set(snap.report,'{sources,closed}',jsonb_build_array(t))||'{"revision":3,"closed":1}'::jsonb;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,snap.business_day,3,v) RETURNING report INTO v;
 IF v->'closedForRelink' IS DISTINCT FROM jsonb_build_array(t) OR v->'feedback' IS DISTINCT FROM snap.report->'feedback'
 THEN RAISE EXCEPTION 'relink attribution'; END IF;
 IF (SELECT report FROM public.assistant_owner_support_days
 WHERE club_id=a AND business_day=snap.business_day AND revision=2) IS DISTINCT FROM snap.report
 THEN RAISE EXCEPTION 'prior snapshot changed'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_support(a,snap.business_day)->'closedForRelink' IS DISTINCT FROM jsonb_build_array(t)
 OR public.assistant_owner_support(a,current_date-40)->'closedForRelink' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'owner read or empty day'; END IF;
 RESET ROLE;
 IF has_function_privilege('service_role','public.assistant_claim_with_food(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim grants'; END IF;
END $$;
