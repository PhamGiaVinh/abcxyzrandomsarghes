\i tests/assistant/identity.pg17.sql
RESET ROLE;
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000026_assistant_journey_status.sql
\i supabase/pending-migrations/20270129000027_assistant_journey_options.sql
-- Minimal FK parents for the real bundle table. No registration or food RPC here.
CREATE TABLE public.assistant_registration_quotes(id uuid PRIMARY KEY);
CREATE TABLE public.assistant_fnb_quotes(id uuid PRIMARY KEY);
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000042_assistant_journey_cancel.sql
-- Install journey confirmation scope here.
\i supabase/pending-migrations/20270129000045_assistant_arrivals.sql
\i supabase/pending-migrations/20270129000046_assistant_arrival_withdraw.sql
\i supabase/pending-migrations/20270129000047_assistant_arrival_privacy.sql
\i supabase/pending-migrations/20270129000035_assistant_bundle_selection.sql
\i supabase/pending-migrations/20270129000044_assistant_bundle_cancel.sql
\i supabase/pending-migrations/20270129000049_assistant_service_cancellations.sql
\i supabase/pending-migrations/20270129000050_assistant_service_receipts.sql
\i supabase/pending-migrations/20270129000080_assistant_room_continuity.sql
\i supabase/pending-migrations/20270129000081_assistant_split_room_guard.sql
\i supabase/pending-migrations/20270130000077_assistant_sold_out.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001';
 room uuid:=gen_random_uuid(); ride uuid:=gen_random_uuid();
 checks jsonb:='{}'; actual jsonb; stock int[];
 ids uuid[]; q jsonb; other jsonb; r jsonb; j uuid; sent bigint:=floor(extract(epoch FROM now()));
BEGIN
 UPDATE public.assistant_links SET revoked_at=now() WHERE revoked_at IS NULL;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,u,411,81,now()-interval '1 minute');
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,room,'room','Twin',current_date+2,1,500),(a,room,'room','Twin',current_date+3,1,500),
 (a,ride,'ride','Airport',now()+interval '1 day',1,80),(b,ride,'ride','Airport',now()+interval '1 day',1,80);
 SELECT array_agg(id ORDER BY starts_at) INTO ids FROM public.assistant_inventory WHERE club_id=a;
 IF public.assistant_journey_quote(a,411,81,1,sent,array_append(ids,(SELECT id FROM public.assistant_inventory WHERE club_id=b))) IS NOT NULL
 THEN RAISE EXCEPTION 'foreign slot'; END IF;
 checks:=jsonb_build_object('T231','foreign slot refused');
 -- Reject invalid combinations before any reservation. Roll back all fixture changes.
 BEGIN
   IF public.assistant_journey_quote(a,411,81,801,sent,ARRAY[ids[2],ids[2]]) IS NOT NULL THEN RAISE EXCEPTION 'T244 duplicate night'; END IF;
   checks:=checks||jsonb_build_object('T244','duplicate night rejected');
   IF public.assistant_journey_quote(a,411,81,802,sent,ARRAY[ids[2],NULL]) IS NOT NULL THEN RAISE EXCEPTION 'T245 missing night'; END IF;
   checks:=checks||jsonb_build_object('T245','missing night rejected');
   IF public.assistant_journey_quote(a,411,81,803,sent,ARRAY[]::uuid[]) IS NOT NULL THEN RAISE EXCEPTION 'T246 empty'; END IF;
   checks:=checks||jsonb_build_object('T246','empty rejected');
   IF public.assistant_journey_quote(a,411,81,804,sent+60,ids) IS NOT NULL THEN RAISE EXCEPTION 'T247 future'; END IF;
   checks:=checks||jsonb_build_object('T247','future rejected');
   IF public.assistant_journey_quote(a,411,81,805,sent-90,ids) IS NOT NULL THEN RAISE EXCEPTION 'T248 before link'; END IF;
   checks:=checks||jsonb_build_object('T248','before link rejected');
   UPDATE public.assistant_inventory SET starts_at=now()-interval '1 hour' WHERE id=ids[1];
   IF public.assistant_journey_quote(a,411,81,806,sent,ids) IS NOT NULL THEN RAISE EXCEPTION 'T249 departed ride'; END IF;
   checks:=checks||jsonb_build_object('T249','departed ride rejected');
   UPDATE public.assistant_inventory SET starts_at=starts_at+interval '1 hour' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,807,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T250 mismatched night time'; END IF;
   checks:=checks||jsonb_build_object('T250','mismatched night time rejected');
   UPDATE public.assistant_inventory SET starts_at=starts_at+interval '23 hours' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,808,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T251 missing middle night'; END IF;
   checks:=checks||jsonb_build_object('T251','missing middle night rejected');
   UPDATE public.assistant_inventory SET label='Twin revised' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,809,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T252 renamed room bypassed continuity'; END IF;
   checks:=checks||jsonb_build_object('T252','renamed room bypassed continuity rejected');
   IF EXISTS(SELECT FROM public.assistant_journeys WHERE request_id BETWEEN 801 AND 809)
   OR EXISTS(SELECT FROM public.assistant_inventory WHERE reserved<>0) THEN RAISE EXCEPTION 'invalid request left orders or stock'; END IF;
   RAISE SQLSTATE 'ZX002';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
 SET LOCAL ROLE service_role;
 actual:=public.assistant_journey_options(a,411,81,sent);
 IF jsonb_array_length(actual) IS DISTINCT FROM 3
 OR public.assistant_journey_options(a,411,82,sent) IS NOT NULL
 OR public.assistant_journey_options(b,411,81,sent) IS NOT NULL
 OR public.assistant_journey_options(a,411,81,sent-300) IS NOT NULL THEN RAISE EXCEPTION 'menu scope'; END IF;
 checks:=checks||jsonb_build_object('T232',jsonb_build_object('eligibleSlots',jsonb_array_length(actual)));
 q:=public.assistant_journey_quote(a,411,81,2,sent,ids);
 IF q IS NULL OR (q->>'total')::bigint<>1080 OR jsonb_array_length(q->'orders')<>2 OR
 public.assistant_journey_quote(a,411,81,2,sent,ids) IS DISTINCT FROM q THEN RAISE EXCEPTION 'quote %',q; END IF;
 j:=(q->>'id')::uuid;
 IF jsonb_typeof(q->'orders') IS DISTINCT FROM 'array' OR q->>'currency' IS DISTINCT FROM 'VND'
 OR (SELECT count(DISTINCT (o->>'id')::uuid) FROM jsonb_array_elements(q->'orders') o)<>2
 OR NOT (q->'orders' @> '[{"kind":"room","price":1000},{"kind":"ride","price":80}]')
 THEN RAISE EXCEPTION 'T233 wrong service lines'; END IF;
 checks:=checks||jsonb_build_object('T233',jsonb_build_object('id',j,'total',q->'total','orders',jsonb_array_length(q->'orders')));
 IF public.assistant_journey_status(a,411,81,j) IS DISTINCT FROM q
 OR public.assistant_journey_status(a,411,82,j) IS NOT NULL
 OR public.assistant_journey_status(b,411,81,j) IS NOT NULL THEN RAISE EXCEPTION 'preview read'; END IF;
 IF public.assistant_journey_confirm(a,411,82,j) IS NOT NULL THEN RAISE EXCEPTION 'wrong chat'; END IF;
 checks:=checks||jsonb_build_object('T234',q->'status','T235','foreign confirmation refused');
 other:=public.assistant_journey_quote(a,411,81,3,sent,ids[1:1]);
 actual:=public.assistant_journey_confirm(a,411,81,(other->>'id')::uuid);
 IF actual->>'status' IS DISTINCT FROM 'CONFIRMED' OR actual->>'confirmed_total' IS DISTINCT FROM '80'
 OR actual#>>'{orders,0,id}' IS DISTINCT FROM other#>>'{orders,0,id}'
 OR actual#>>'{orders,0,slots,0,id}' IS DISTINCT FROM ids[1]::text THEN RAISE EXCEPTION 'ride'; END IF;
 checks:=checks||jsonb_build_object('T236',jsonb_build_object('order',actual#>'{orders,0,id}','total',actual->'confirmed_total'));
 r:=public.assistant_journey_confirm(a,411,81,j);
 IF public.assistant_journey_status(a,411,81,j) IS DISTINCT FROM r THEN RAISE EXCEPTION 'recovery'; END IF;
 IF r->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR r->>'confirmed_total' IS DISTINCT FROM '1000'
 OR public.assistant_journey_confirm(a,411,81,j) IS DISTINCT FROM r THEN RAISE EXCEPTION 'partial %',r; END IF;
 IF r->'orders' IS DISTINCT FROM (SELECT jsonb_agg(o||jsonb_build_object('status',
   CASE o->>'kind' WHEN 'room' THEN 'CONFIRMED' ELSE 'NEEDS_REVIEW' END)||
   CASE WHEN o->>'kind'='ride' THEN '{"reason":"SOLD_OUT"}'::jsonb ELSE '{}'::jsonb END ORDER BY n)
   FROM jsonb_array_elements(q->'orders') WITH ORDINALITY AS lines(o,n))
 THEN RAISE EXCEPTION 'T238 item ID, quoted detail or outcome changed'; END IF;
 actual:=public.assistant_journey_options(a,411,81,sent);
 IF actual IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'sold out'; END IF;
 checks:=checks||jsonb_build_object('T237',r->'id','T238',jsonb_build_object('total',r->'confirmed_total',
   'items',(SELECT jsonb_object_agg(o->>'kind',jsonb_build_object('id',o->'id','state',o->'status'))
    FROM jsonb_array_elements(r->'orders') o)),'T239',actual);
 RESET ROLE;
 SELECT array_agg(reserved ORDER BY starts_at) INTO stock FROM public.assistant_inventory WHERE club_id=a;
 IF stock IS DISTINCT FROM ARRAY[1,1,1] OR EXISTS(SELECT FROM public.assistant_inventory WHERE club_id=b AND reserved<>0)
 THEN RAISE EXCEPTION 'capacity'; END IF;
 checks:=checks||jsonb_build_object('T240',stock);
 UPDATE public.assistant_inventory SET capacity=2 WHERE club_id=a;
 q:=public.assistant_journey_quote(a,411,81,4,sent,ids[2:3]);
 j:=(q->>'id')::uuid;
 UPDATE public.assistant_inventory SET price=501 WHERE id=ids[3];
 actual:=public.assistant_journey_confirm(a,411,81,j);
 IF actual->>'status' IS DISTINCT FROM 'NEEDS_REVIEW' OR actual->>'confirmed_total' IS DISTINCT FROM '0'
 OR (SELECT sum(reserved) FROM public.assistant_inventory)<>3 OR (actual#>'{orders,0}') ? 'reason' THEN RAISE EXCEPTION 'repriced room'; END IF;
 checks:=checks||jsonb_build_object('T241',actual->'status');
 q:=public.assistant_journey_quote(a,411,81,5,sent,ids);
 j:=(q->>'id')::uuid;
 UPDATE public.assistant_journeys SET expires_at=now() WHERE id=j;
 actual:=public.assistant_journey_status(a,411,81,j);
 IF actual->>'status' IS DISTINCT FROM 'EXPIRED' OR public.assistant_journey_status(a,411,81,j) IS DISTINCT FROM actual
 OR EXISTS(SELECT FROM public.assistant_journeys WHERE id=j AND result IS NOT NULL) THEN RAISE EXCEPTION 'read mutated'; END IF;
 checks:=checks||jsonb_build_object('T242',actual->'status');
 actual:=public.assistant_journey_confirm(a,411,81,j);
 IF actual->>'status' IS DISTINCT FROM 'EXPIRED'
 OR (SELECT sum(reserved) FROM public.assistant_inventory)<>3 THEN RAISE EXCEPTION 'expired'; END IF;
 IF (SELECT array_agg(reserved ORDER BY starts_at) FROM public.assistant_inventory WHERE club_id=a) IS DISTINCT FROM stock
 THEN RAISE EXCEPTION 'expired or repriced booking moved inventory'; END IF;
 PERFORM set_config('test.journey_checks',(checks||jsonb_build_object('T243',actual->'status'))::text,false);
END $$;
SELECT 'JOURNEY='||current_setting('test.journey_checks');
\i tests/assistant/arrival.pg17.sql
SELECT 'journey passed';
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
