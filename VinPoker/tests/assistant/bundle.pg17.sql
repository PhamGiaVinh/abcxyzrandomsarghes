\i supabase/pending-migrations/20270129000023_assistant_reentry.sql
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000035_assistant_bundle_selection.sql
\i supabase/pending-migrations/20270129000036_assistant_bundle_food_validation.sql
\i supabase/pending-migrations/20270129000037_assistant_bundle_registration_conflict.sql
\i supabase/pending-migrations/20270129000043_assistant_bundle_confirmation_scope.sql
\i supabase/pending-migrations/20270129000044_assistant_bundle_cancel.sql
\i supabase/pending-migrations/20270129000080_assistant_room_continuity.sql
\i supabase/pending-migrations/20270129000081_assistant_split_room_guard.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 player uuid:='91000000-0000-4000-8000-000000000002';
 tour uuid; binding uuid; rid uuid; jid uuid; slot1 uuid:=gen_random_uuid(); slot2 uuid:=gen_random_uuid();
 sent bigint:=floor(extract(epoch FROM statement_timestamp())); preview jsonb; res jsonb;
BEGIN
 IF EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('assistant_register_confirm_item','assistant_reentry_confirm_item',
      'assistant_fnb_confirm_item','assistant_journey_confirm_item')
    AND (has_function_privilege('service_role',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE')
      OR has_function_privilege('anon',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'internal writer exposed'; END IF;
 SELECT id INTO STRICT tour FROM public.tournaments WHERE club_id=a;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,player,111,81,statement_timestamp()-interval '1 minute') RETURNING id INTO binding;
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(slot1,a,gen_random_uuid(),'ride','Airport',now()+interval '1 day',1,80),
 (slot2,a,gen_random_uuid(),'room','Twin',now()+interval '1 day',1,500);
 BEGIN
   INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
   SELECT a,resource,'room','Renamed',starts_at+interval '2 days',1,500 FROM public.assistant_inventory WHERE id=slot2;
   SELECT public.assistant_journey_quote(a,111,81,900,sent,ARRAY[slot2]) INTO preview;
   SELECT public.assistant_journey_quote(a,111,81,901,sent,ARRAY[id]) INTO res FROM public.assistant_inventory WHERE label='Renamed' AND club_id=a;
   jid:=(preview->>'id')::uuid;
   UPDATE public.assistant_journeys SET quote=jsonb_set(quote,'{orders}',(preview->'orders')||(res->'orders')),
     slots=array_append(slots,(res#>>'{orders,0,slots,0,id}')::uuid) WHERE id=jid;
   SET LOCAL ROLE service_role;
   res:=public.assistant_journey_confirm(a,111,81,jid);
   IF res->>'status' IS DISTINCT FROM 'NEEDS_REVIEW' OR res->>'confirmed_total' IS DISTINCT FROM '0'
   OR jsonb_array_length(res->'orders')<>2 OR public.assistant_journey_confirm(a,111,81,jid) IS DISTINCT FROM res
   THEN RAISE EXCEPTION 'T252 legacy split room'; END IF;
   RESET ROLE;
   IF EXISTS(SELECT FROM public.assistant_inventory WHERE club_id=a AND reserved>0)
   THEN RAISE EXCEPTION 'T252 legacy stock'; END IF;
   RAISE SQLSTATE 'ZX002';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
 SET LOCAL ROLE service_role;
 rid:=(public.assistant_register_quote(a,111,81,tour,1,sent)->>'id')::uuid;
 jid:=(public.assistant_journey_quote(a,111,81,2,sent,ARRAY[slot1,slot2])->>'id')::uuid;
 IF public.assistant_bundle_preview(a,111,82,jid,rid,NULL) IS NOT NULL OR
 public.assistant_bundle_confirm(a,111,81,jid) IS NOT NULL THEN RAISE EXCEPTION 'scope or early write'; END IF;
 IF public.assistant_bundle_select(a,111,81,sent,'register+food') IS NOT NULL
 OR public.assistant_bundle_select(a,111,81,sent-500,'register') IS NOT NULL
 OR public.assistant_bundle_select(a,111,81,sent,'reentry') IS NOT NULL THEN RAISE EXCEPTION 'wrong selection'; END IF;
 preview:=public.assistant_bundle_select(a,111,81,sent,'register');
 IF public.assistant_bundle_status(a,111,81,jid)->'preview' IS DISTINCT FROM preview
 OR public.assistant_bundle_status(a,111,82,jid) IS NOT NULL THEN RAISE EXCEPTION 'preview read'; END IF;
 IF preview#>>'{registration,total}' IS DISTINCT FROM '1100000' OR preview#>>'{services,total}' IS DISTINCT FROM '580'
 OR preview IS DISTINCT FROM public.assistant_bundle_preview(a,111,81,jid,rid,NULL)
 OR public.assistant_bundle_confirm(a,111,82,jid) IS NOT NULL THEN RAISE EXCEPTION 'preview'; END IF;
 IF public.assistant_register_confirm(a,111,81,rid) IS DISTINCT FROM jsonb_build_object('status','BUNDLED','id',jid)
 OR public.assistant_journey_confirm(a,111,81,jid) IS DISTINCT FROM jsonb_build_object('status','BUNDLED','id',jid)
 OR public.assistant_register_confirm(a,111,82,rid) IS NOT NULL
 THEN RAISE EXCEPTION 'standalone confirmation after grouping'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.tournament_registrations WHERE player_id=player) THEN RAISE EXCEPTION 'premature registration'; END IF;
 UPDATE public.assistant_inventory SET capacity=0 WHERE id=slot1;
 SET LOCAL ROLE service_role;
 res:=public.assistant_bundle_confirm(a,111,81,jid);
 IF public.assistant_bundle_cancel(a,111,81,jid) IS DISTINCT FROM res
 OR public.assistant_bundle_cancel(a,111,82,jid) IS NOT NULL THEN RAISE EXCEPTION 'cancel after partial'; END IF;
 IF public.assistant_bundle_status(a,111,81,jid)->'result' IS DISTINCT FROM res THEN RAISE EXCEPTION 'receipt read'; END IF;
 IF res->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED' OR res#>>'{registration,status}' IS DISTINCT FROM 'pending'
 OR res#>>'{services,confirmed_total}' IS DISTINCT FROM '500'
 OR res IS DISTINCT FROM public.assistant_bundle_confirm(a,111,81,jid) THEN RAISE EXCEPTION 'partial booking %',res; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.tournament_registrations WHERE player_id=player)<>1
 OR (SELECT sum(reserved) FROM public.assistant_inventory)<>1 THEN RAISE EXCEPTION 'bundle conservation'; END IF;
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=binding;
 IF public.assistant_bundle_confirm(a,111,81,jid) IS NOT NULL THEN RAISE EXCEPTION 'unlink'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS combined Cashier registration, room, lost ride, scoped replay and revocation';
