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
\i supabase/pending-migrations/20270129000045_assistant_arrivals.sql
\i supabase/pending-migrations/20270129000046_assistant_arrival_withdraw.sql
\i supabase/pending-migrations/20270129000047_assistant_arrival_privacy.sql
\i supabase/pending-migrations/20270129000035_assistant_bundle_selection.sql
\i supabase/pending-migrations/20270129000044_assistant_bundle_cancel.sql
\i supabase/pending-migrations/20270129000049_assistant_service_cancellations.sql
\i supabase/pending-migrations/20270129000050_assistant_service_receipts.sql
\i supabase/pending-migrations/20270129000080_assistant_room_continuity.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001';
 room uuid:=gen_random_uuid(); ride uuid:=gen_random_uuid();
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
 -- Reject invalid combinations before any reservation. Roll back all fixture changes.
 BEGIN
   IF public.assistant_journey_quote(a,411,81,801,sent,ARRAY[ids[2],ids[2]]) IS NOT NULL THEN RAISE EXCEPTION 'T244 duplicate night'; END IF;
   IF public.assistant_journey_quote(a,411,81,802,sent,ARRAY[ids[2],NULL]) IS NOT NULL THEN RAISE EXCEPTION 'T245 missing night'; END IF;
   IF public.assistant_journey_quote(a,411,81,803,sent,ARRAY[]::uuid[]) IS NOT NULL THEN RAISE EXCEPTION 'T246 empty'; END IF;
   IF public.assistant_journey_quote(a,411,81,804,sent+60,ids) IS NOT NULL THEN RAISE EXCEPTION 'T247 future'; END IF;
   IF public.assistant_journey_quote(a,411,81,805,sent-90,ids) IS NOT NULL THEN RAISE EXCEPTION 'T248 before link'; END IF;
   UPDATE public.assistant_inventory SET starts_at=now()-interval '1 hour' WHERE id=ids[1];
   IF public.assistant_journey_quote(a,411,81,806,sent,ids) IS NOT NULL THEN RAISE EXCEPTION 'T249 departed ride'; END IF;
   UPDATE public.assistant_inventory SET starts_at=starts_at+interval '1 hour' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,807,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T250 mismatched night time'; END IF;
   UPDATE public.assistant_inventory SET starts_at=starts_at+interval '23 hours' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,808,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T251 missing middle night'; END IF;
   UPDATE public.assistant_inventory SET label='Twin revised' WHERE id=ids[3];
   IF public.assistant_journey_quote(a,411,81,809,sent,ids[2:3]) IS NOT NULL THEN RAISE EXCEPTION 'T252 renamed room bypassed continuity'; END IF;
   RAISE SQLSTATE 'ZX002';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
 SET LOCAL ROLE service_role;
 IF jsonb_array_length(public.assistant_journey_options(a,411,81,sent)) IS DISTINCT FROM 3
 OR public.assistant_journey_options(a,411,82,sent) IS NOT NULL
 OR public.assistant_journey_options(b,411,81,sent) IS NOT NULL
 OR public.assistant_journey_options(a,411,81,sent-300) IS NOT NULL THEN RAISE EXCEPTION 'menu scope'; END IF;
 q:=public.assistant_journey_quote(a,411,81,2,sent,ids);
 IF q IS NULL OR (q->>'total')::bigint<>1080 OR jsonb_array_length(q->'orders')<>2 OR
 public.assistant_journey_quote(a,411,81,2,sent,ids) IS DISTINCT FROM q THEN RAISE EXCEPTION 'quote %',q; END IF;
 j:=(q->>'id')::uuid;
 IF public.assistant_journey_status(a,411,81,j) IS DISTINCT FROM q
 OR public.assistant_journey_status(a,411,82,j) IS NOT NULL
 OR public.assistant_journey_status(b,411,81,j) IS NOT NULL THEN RAISE EXCEPTION 'preview read'; END IF;
 IF public.assistant_journey_confirm(a,411,82,j) IS NOT NULL THEN RAISE EXCEPTION 'wrong chat'; END IF;
 other:=public.assistant_journey_quote(a,411,81,3,sent,ids[1:1]);
 IF public.assistant_journey_confirm(a,411,81,(other->>'id')::uuid)->>'status' IS DISTINCT FROM 'CONFIRMED' THEN RAISE EXCEPTION 'ride'; END IF;
 r:=public.assistant_journey_confirm(a,411,81,j);
 IF public.assistant_journey_status(a,411,81,j) IS DISTINCT FROM r THEN RAISE EXCEPTION 'recovery'; END IF;
 IF r->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR r->>'confirmed_total' IS DISTINCT FROM '1000'
 OR public.assistant_journey_confirm(a,411,81,j) IS DISTINCT FROM r THEN RAISE EXCEPTION 'partial %',r; END IF;
 IF public.assistant_journey_options(a,411,81,sent) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'sold out'; END IF;
 RESET ROLE;
 IF (SELECT sum(reserved) FROM public.assistant_inventory)<>3 THEN RAISE EXCEPTION 'capacity'; END IF;
 UPDATE public.assistant_inventory SET capacity=2 WHERE club_id=a;
 q:=public.assistant_journey_quote(a,411,81,4,sent,ids[2:3]);
 j:=(q->>'id')::uuid;
 UPDATE public.assistant_inventory SET price=501 WHERE id=ids[3];
 IF public.assistant_journey_confirm(a,411,81,j)->>'status' IS DISTINCT FROM 'NEEDS_REVIEW'
 OR (SELECT sum(reserved) FROM public.assistant_inventory)<>3 THEN RAISE EXCEPTION 'repriced room'; END IF;
 q:=public.assistant_journey_quote(a,411,81,5,sent,ids);
 j:=(q->>'id')::uuid;
 UPDATE public.assistant_journeys SET expires_at=now() WHERE id=j;
 IF public.assistant_journey_status(a,411,81,j)->>'status' IS DISTINCT FROM 'EXPIRED'
 OR EXISTS(SELECT FROM public.assistant_journeys WHERE id=j AND result IS NOT NULL) THEN RAISE EXCEPTION 'read mutated'; END IF;
 IF public.assistant_journey_confirm(a,411,81,j)->>'status' IS DISTINCT FROM 'EXPIRED'
 OR (SELECT sum(reserved) FROM public.assistant_inventory)<>3 THEN RAISE EXCEPTION 'expired'; END IF;
END $$;
\i tests/assistant/arrival.pg17.sql
SELECT 'journey passed';
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
