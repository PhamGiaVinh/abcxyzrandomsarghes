\i tests/assistant/registration-digest.pg17.sql
-- Synthetic F&B timestamps. Quote schema and reporting functions from source.
CREATE TABLE public.fnb_orders(id uuid PRIMARY KEY,club_id uuid,client_request_id text,
 paid_at timestamptz, shipped_at timestamptz, cancelled_at timestamptz);
\i supabase/pending-migrations/20270129000031_assistant_fnb_quotes.sql
\i supabase/pending-migrations/20270129000033_assistant_food_digest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 lo timestamptz; hi timestamptz; rid uuid; qid uuid; oid uuid; food jsonb;
 day_row public.assistant_owner_support_days; binding_id uuid; payload jsonb;
BEGIN
 SELECT * INTO STRICT day_row FROM public.assistant_owner_support_days
 WHERE club_id=a ORDER BY business_day DESC, revision DESC LIMIT 1;
 SELECT id INTO STRICT binding_id FROM public.assistant_links WHERE club_id=a;
 SELECT result INTO STRICT payload FROM public.assistant_journeys WHERE binding=binding_id AND request_id=1;
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at,result)
 VALUES(binding_id,4,'{}','{}',now(),jsonb_build_object('checked_at',day_row.report->'start',
 'orders',(SELECT jsonb_agg(item||jsonb_build_object('id',gen_random_uuid()))
 FROM jsonb_array_elements(payload->'orders') item)));
 lo:=(day_row.report->>'start')::timestamptz;
 hi:=(day_row.report->>'endExclusive')::timestamptz;
 SELECT id INTO STRICT rid FROM public.tournament_registrations WHERE club_id=a AND reference_code='TEST1';
 FOR n IN 1..5 LOOP
   qid:=gen_random_uuid(); oid:=gen_random_uuid();
   INSERT INTO public.fnb_orders VALUES(oid,a,CASE WHEN n=5 THEN 'manual' ELSE 'assistant:'||qid::text END,
     CASE WHEN n=3 THEN hi ELSE lo+interval '1 hour' END,
     CASE WHEN n=1 THEN lo+interval '2 hours' END,CASE WHEN n=2 THEN lo+interval '3 hours' END);
   INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
   VALUES(qid,binding_id,rid,n,'{}','{}',hi,oid,CASE WHEN n=4 THEN hi ELSE lo END);
 END LOOP;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
 VALUES(a,day_row.business_day,2,day_row.report||jsonb_build_object('revision',2));
 SELECT report->'food' INTO STRICT food FROM public.assistant_owner_support_days WHERE club_id=a AND business_day=day_row.business_day AND revision=2;
 IF jsonb_array_length(food->'created') IS DISTINCT FROM 3 OR jsonb_array_length(food->'paid') IS DISTINCT FROM 2
 OR jsonb_array_length(food->'shipped') IS DISTINCT FROM 1 OR jsonb_array_length(food->'cancelled') IS DISTINCT FROM 1
 OR NOT ((food->'paid') @> (food->'shipped')) OR NOT ((food->'paid') @> (food->'cancelled'))
 THEN RAISE EXCEPTION 'food cohort'; END IF;
 IF has_function_privilege('service_role','public.assistant_claim_with_bookings(uuid,bigint)','EXECUTE') THEN RAISE EXCEPTION 'food grants'; END IF;
 IF has_function_privilege('service_role','public.assistant_claim_with_registrations(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'claim grants'; END IF;
END $$;
