-- Expand the synthetic order ledger with the native cashier receipt fields.
ALTER TABLE public.fnb_orders ADD COLUMN subtotal_vnd bigint, ADD COLUMN is_comp boolean DEFAULT false,
 ADD COLUMN status text, ADD COLUMN paid_by uuid, ADD COLUMN cancelled_by uuid, ADD COLUMN payment_method text DEFAULT 'cash';
CREATE TABLE public.fnb_order_events(id uuid DEFAULT gen_random_uuid(),order_id uuid,club_id uuid,
 action text,old_status text,new_status text,actor uuid);
\i supabase/pending-migrations/20270129000097_assistant_food_sales.sql
\i supabase/pending-migrations/20270130000033_assistant_food_totals.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001'; d date:='2024-09-12';
 lo timestamptz; link_id uuid; rid uuid; oid uuid; qid uuid; t timestamptz; r jsonb; n integer;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 SELECT binding,registration_id INTO STRICT link_id,rid FROM public.assistant_fnb_quotes WHERE request_id=1;
 FOR n IN 1..6 LOOP
   oid:=gen_random_uuid(); qid:=gen_random_uuid();
   t:=lo+CASE WHEN n<=2 THEN 0 ELSE n END*interval '1 day';
   INSERT INTO public.fnb_orders(id,club_id,client_request_id,subtotal_vnd,is_comp,status,paid_by,paid_at,cancelled_by,cancelled_at)
   VALUES(oid,a,'assistant:'||qid::text,n*10000,n=2,CASE WHEN n=1 THEN 'cancelled' ELSE 'paid' END,u,t,
     CASE WHEN n=1 THEN u END,CASE WHEN n=1 THEN lo+interval '1 day' END);
   INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
   VALUES(qid,link_id,rid,100+n,'{}',jsonb_build_object('currency','VND','method','cash','total',CASE WHEN n=5 THEN 1 ELSE n*10000 END),t,oid,t-interval '1 day');
   INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor)
   VALUES(oid,CASE WHEN n=3 THEN b ELSE a END,'paid','pending','paid',u);
   IF n=1 THEN INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor)
     VALUES(oid,a,'cancelled','paid','cancelled',u); END IF;
   IF n=4 THEN INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor)
     VALUES(oid,a,'paid','pending','paid',u); END IF;
 END LOOP;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 r:=public.assistant_owner_support(a,d)->'foodSales';
 IF r->>'afterCancellations' IS DISTINCT FROM '10000' OR r->>'priorPeriodReversals' IS DISTINCT FROM '0'
 OR r->>'sales' IS DISTINCT FROM '10000' OR r->>'reversals' IS DISTINCT FROM '0'
 OR jsonb_array_length(r->'sources') IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'sale %',r; END IF;
 r:=public.assistant_owner_support(a,d+1)->'foodSales';
 IF r->>'afterCancellations' IS DISTINCT FROM '-10000' OR r->>'priorPeriodReversals' IS DISTINCT FROM '10000'
 OR r->>'sales' IS DISTINCT FROM '0' OR r->>'reversals' IS DISTINCT FROM '10000'
 OR r#>>'{sources,0,cancel}' IS NULL THEN RAISE EXCEPTION 'next-day reversal %',r; END IF;
 IF public.assistant_owner_support(a,d+2)#>>'{foodSales,sales}' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'empty day'; END IF;
 FOR n IN 3..5 LOOP
   r:=public.assistant_owner_support(a,d+n)->'foodSales';
   IF r ? 'afterCancellations' OR r ? 'priorPeriodReversals' OR r->'sales' IS DISTINCT FROM 'null'::jsonb OR jsonb_array_length(r->'review') IS DISTINCT FROM 1
   THEN RAISE EXCEPTION 'uncertain ledger %',r; END IF;
 END LOOP;
END $$;
ROLLBACK;
SELECT 'PASS bot food sale, next-day reversal, comp exclusion, foreign and duplicate receipts, price mismatch';
