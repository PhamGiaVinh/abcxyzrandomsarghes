DO $$
DECLARE src jsonb; invalid jsonb; actor text; m jsonb:='{
 "registered_players":{"state":"AVAILABLE","value":2},"attendance_players":{"state":"AVAILABLE","value":2},
 "entries_count":{"state":"AVAILABLE","value":2},"rake_paid_vnd":{"state":"AVAILABLE","value":48},
 "service_fee_paid_vnd":{"state":"AVAILABLE","value":20}}';
 tour uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); one uuid:=gen_random_uuid();
 two uuid:=gen_random_uuid(); three uuid:=gen_random_uuid(); manual uuid:=gen_random_uuid();
BEGIN
 FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(actor,'public.assistant_owner_tour_cohort(jsonb,jsonb)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_claim_before_tour_cohort(uuid,bigint)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_owner_claim(uuid,bigint)','EXECUTE')<>(actor='service_role')
   THEN RAISE EXCEPTION 'cohort grants'; END IF;
 END LOOP;
 WITH rows AS (
   SELECT n,jsonb_build_object('tour',t,'id',id,'fees',jsonb_build_object('rake',12,'service',5,
     'receipts',jsonb_build_array(gen_random_uuid())),'entries',CASE WHEN n IN (1,4)
       THEN jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'present',true)) ELSE '[]'::jsonb END) AS r
   FROM (VALUES (1,tour,one),(2,other,two),(3,other,three),(4,tour,manual)) v(n,t,id)
 ), finance AS (
   SELECT jsonb_agg(jsonb_build_object('tour',t,'buys',2,'rake',24,'service',10,'waiting',0,
     'unavailable',0,'originReview',0,'bot',jsonb_build_object('ids',ids,'rake',12*n,'service',5*n)) ORDER BY n) AS f
   FROM (VALUES (tour,1,jsonb_build_array(one)),(other,2,jsonb_build_array(two,three))) x(t,n,ids)
 )
 SELECT jsonb_build_object('guests',jsonb_build_array(jsonb_agg(r ORDER BY n) FILTER(WHERE n<=2),
   jsonb_agg(r ORDER BY n) FILTER(WHERE n>2)),'finance',(SELECT f FROM finance)) INTO src FROM rows;
 IF public.assistant_owner_tour_cohort(src,m) IS DISTINCT FROM '{"guests":2,"registrations":3,"attended":1}'::jsonb
 OR public.assistant_owner_tour_cohort(src,m-'registered_players') IS DISTINCT FROM '{"review":true}'::jsonb
 THEN RAISE EXCEPTION 'cross-tournament guest or manual attendance'; END IF;
 FOREACH invalid IN ARRAY ARRAY[src-'finance',src#-'{finance,1}',src#-'{guests,1,0,fees}',
   jsonb_set(src,'{finance,1,bot}','null'),jsonb_set(src,'{finance,1,originReview}','1'),
   jsonb_set(src,'{finance,1,bot,ids,1}',to_jsonb(two)),jsonb_set(src,'{finance,0,bot,ids,0}',to_jsonb(three)),
   jsonb_set(src,'{finance,1,rake}','12'),jsonb_set(src,'{finance,1,bot,service}','5'),
   jsonb_set(src,'{guests,1,0,fees,receipts}',src#>'{guests,0,0,fees,receipts}'),
   jsonb_set(src,'{guests,1,1,entries}',src#>'{guests,0,0,entries}')] LOOP
   IF public.assistant_owner_tour_cohort(invalid,m) IS DISTINCT FROM '{"review":true}'::jsonb
   THEN RAISE EXCEPTION 'inconsistent receipts counted'; END IF;
 END LOOP;
END $$;
SELECT 'PASS tournament-day guests across two tours, separate manual attendance, duplicate and missing evidence, grants';
