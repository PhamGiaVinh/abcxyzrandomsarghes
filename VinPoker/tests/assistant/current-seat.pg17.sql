\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'vp_ai_00' OR current_user <> 'vp_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR inet_server_port() <> 56483
  THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;

-- Extend the disposable Cashier schema with the session keys required by Floor.
CREATE ROLE postgres NOLOGIN;
ALTER TABLE public.tournaments ADD COLUMN deleted_at timestamptz;
CREATE TABLE public.table_sessions (
  id uuid PRIMARY KEY, game_table_id uuid REFERENCES public.game_tables,
  tournament_id uuid REFERENCES public.tournaments, club_id uuid REFERENCES public.clubs,
  closed_at timestamptz
);
ALTER TABLE public.tournament_tables ADD COLUMN game_table_id uuid REFERENCES public.game_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions;
ALTER TABLE public.tournament_seats ADD COLUMN tournament_table_id uuid REFERENCES public.tournament_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.seat_assignment_history ADD COLUMN created_at timestamptz DEFAULT now();
GRANT USAGE ON SCHEMA auth, floor_private TO postgres;
GRANT SELECT ON public.tournaments, public.tournament_tables, public.game_tables,
  public.table_sessions, public.tournament_entries, public.tournament_seats,
  public.seat_draw_receipts, public.seat_assignment_history TO postgres;
\i supabase/migrations/20270128000044_floor_seat_ticket_read_v1.sql

\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000019_assistant_registration_status.sql
\i supabase/pending-migrations/20270129000020_assistant_ticket.sql
\i supabase/pending-migrations/20270129000103_assistant_collection_evidence.sql
\i supabase/pending-migrations/20270129000104_cashier_registration_evidence.sql

-- Synthetic F&B contract only. Original seat proof below uses the Floor reader.
CREATE TABLE public.fnb_settings(club_id uuid PRIMARY KEY,guest_order_enabled boolean);
CREATE TABLE public.fnb_table_qr_tokens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid,table_ref uuid,
 token text,is_active boolean DEFAULT true,revoked_at timestamptz);

\i supabase/pending-migrations/20270129000030_assistant_fnb_menu.sql
\i tests/assistant/fnb-contract.pg17.sql
\i supabase/pending-migrations/20270129000056_assistant_kitchen_review.sql
\i supabase/pending-migrations/20270129000149_assistant_food_availability.sql
BEGIN;
\i tests/assistant/support-checks.pg17.sql
DO $$
DECLARE
  cart jsonb:='[{"menu_item_id":"91000000-0000-4000-8000-000000000003","qty":2,"price":1}]';
  offer jsonb; food_id uuid; receipt jsonb;
  web_state text; staff_state text;
  tour uuid; club uuid; player uuid; owner_actor uuid; other_actor uuid;
  physical uuid := gen_random_uuid(); logical uuid := gen_random_uuid();
  session_id uuid := gen_random_uuid(); entry uuid := gen_random_uuid();
  ref text; sent bigint:=floor(extract(epoch FROM statement_timestamp())); rid uuid; binding uuid; seat uuid := gen_random_uuid(); result jsonb;
BEGIN
  SELECT t.id,c.id,r.player_id,c.owner_id INTO STRICT tour,club,player,owner_actor
    FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
    JOIN public.tournament_registrations r ON r.tournament_id=t.id
    WHERE c.name='AI TEST A';
  SELECT owner_id INTO STRICT other_actor FROM public.clubs WHERE name='AI TEST B';
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  INSERT INTO public.tournament_registrations(club_id,tournament_id,player_id,buy_in,total_pay,reference_code)
    VALUES(club,tour,other_actor,1000000,1000000,'TEST-PARTIAL') RETURNING id INTO rid;
  result:=public.assistant_my_registration(club,rid);
  IF result->>'collection' IS DISTINCT FROM 'unverified' OR result->>'payment' IS DISTINCT FROM 'unverified' OR result->>'remaining' IS NOT NULL THEN RAISE EXCEPTION 'T181 missing receipt'; END IF;
  PERFORM pg_temp.support_check(181,'no receipt',jsonb_build_object('payment',result->'payment','collection',result->'collection','remaining',result->'remaining'),'{"payment":"unverified","collection":"unverified","remaining":null}');
  BEGIN
    UPDATE public.tournament_registrations SET status='confirmed' WHERE id=rid;
    result:=public.assistant_my_registration(club,rid);
    IF (result @> '{"registration":"confirmed","collection":"unverified","payment":"paid_review","remaining":null}') IS NOT TRUE
    THEN RAISE EXCEPTION 'missing collection masked by registration'; END IF;
    UPDATE public.tournament_registrations SET total_pay=0,buy_in=0 WHERE id=rid;
    result:=public.assistant_my_registration(club,rid);
    IF (result @> '{"registration":"confirmed","collection":"no_charge","payment":"confirmed"}') IS NOT TRUE
    THEN RAISE EXCEPTION 'zero charge confused with missing collection'; END IF;
    RAISE EXCEPTION 'rollback confirmed fixture' USING ERRCODE='P0777';
  EXCEPTION WHEN SQLSTATE 'P0777' THEN NULL; END;
  INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
    SELECT club,tour,rid,m.shift_id,'in','cash','buyin',400000,400000,owner_actor,'test-partial'
    FROM public.cashier_buyin_movements m WHERE m.club_id=club LIMIT 1;
  result:=public.assistant_my_registration(club,rid);
  IF (result @> '{"collection":"partial","payment":"partial","received":"400000","remaining":"600000"}') IS NOT TRUE THEN RAISE EXCEPTION 'T182 partial'; END IF;
  PERFORM pg_temp.support_check(182,'partial collection VND',jsonb_build_object('payment',result->'payment','received',result->'received','remaining',result->'remaining'),'{"payment":"partial","received":"400000","remaining":"600000"}');
  BEGIN
    UPDATE public.tournament_registrations SET status='confirmed' WHERE id=rid;
    result:=public.assistant_my_registration(club,rid);
    IF (result @> '{"registration":"confirmed","collection":"partial","payment":"paid_review","remaining":null}') IS NOT TRUE
    THEN RAISE EXCEPTION 'partial collection masked by registration'; END IF;
    RAISE EXCEPTION 'rollback confirmed fixture' USING ERRCODE='P0777';
  EXCEPTION WHEN SQLSTATE 'P0777' THEN NULL; END;
  INSERT INTO public.cashier_refund_requests(club_id,tournament_id,registration_id,amount,status,reason,requested_by,paid_at)
    VALUES(club,tour,rid,400000,'paid','TEST refund',owner_actor,now());
  result:=public.assistant_my_registration(club,rid);
  IF result->>'payment' IS DISTINCT FROM 'refunded' OR result->>'remaining' IS NOT NULL THEN RAISE EXCEPTION 'T183 refund'; END IF;
  PERFORM pg_temp.support_check(183,'refunded without balance',jsonb_build_object('payment',result->'payment','remaining',result->'remaining'),'{"payment":"refunded","remaining":null}');
  SELECT id INTO STRICT rid FROM public.tournament_registrations WHERE tournament_id=tour AND player_id=player;
  INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(club,player,111,81,statement_timestamp()-interval '20 seconds') RETURNING id INTO binding;
  SELECT reference_code INTO STRICT ref FROM public.tournament_registrations WHERE id=rid;
  INSERT INTO public.tournament_registrations(club_id,tournament_id,player_id,buy_in,total_pay,reference_code,status,source_entry_id)
  VALUES(club,tour,player,1000000,1000000,'REENTRY-12345678','cancelled',gen_random_uuid());
  SET LOCAL ROLE service_role;
  IF has_function_privilege('anon','public.cashier_registration_evidence_v1(uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.cashier_registration_evidence_v1(uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.assistant_registration_status(uuid,uuid,uuid)','EXECUTE')
    OR public.cashier_registration_evidence_v1(club,tour,other_actor,rid) IS NOT NULL
    OR public.cashier_registration_evidence_v1(gen_random_uuid(),tour,player,rid) IS NOT NULL
    OR public.cashier_registration_evidence_v1(club,gen_random_uuid(),player,rid) IS NOT NULL
  THEN RAISE EXCEPTION 'cashier evidence actor, club, tournament or grants'; END IF;
  PERFORM pg_temp.support_check(216,'cancelled entry',public.assistant_ticket(club,111,81,'REENTRY-12345678',sent)->'registration','"cancelled"');
  PERFORM pg_temp.support_check(217,'ticket binding',jsonb_build_object(
    'payment',public.assistant_ticket(club,111,81,ref,sent)->'payment',
    'prior',public.assistant_ticket(club,111,81,ref,sent-30) IS NOT NULL,
    'peer',public.assistant_ticket(club,111,82,ref,sent) IS NOT NULL,
    'bot',public.assistant_ticket(club,112,81,ref,sent) IS NOT NULL),
    '{"payment":"paid_waiting_seat","prior":false,"peer":false,"bot":false}');
  PERFORM pg_temp.support_check(226,'future ticket accepted',to_jsonb(public.assistant_ticket(club,111,81,ref,sent+10) IS NOT NULL),'false');
  PERFORM pg_temp.support_check(227,'malformed reference accepted',to_jsonb(public.assistant_ticket(club,111,81,ref||'9',sent) IS NOT NULL),'false');
  PERFORM pg_temp.support_check(228,'missing ticket accepted',to_jsonb(public.assistant_ticket(club,111,81,'VINREGZZZZZZZZ',sent) IS NOT NULL),'false');
  PERFORM pg_temp.support_check(229,'missing timestamp accepted',to_jsonb(public.assistant_ticket(club,111,81,ref,NULL) IS NOT NULL),'false');
  PERFORM pg_temp.support_check(230,'wrong binding accepted',to_jsonb(public.assistant_linked_registration(club,111,81,gen_random_uuid(),rid) IS NOT NULL),'false');
  result:=public.assistant_linked_registration(club,111,81,binding,rid);
  IF (result @> '{"collection":"matched","payment":"paid_waiting_seat","registration":"pending","seat":"waiting","remaining":"0"}') IS NOT TRUE
    OR public.assistant_linked_registration(club,111,82,binding,rid) IS NOT NULL
    THEN RAISE EXCEPTION 'T184 paid pending or foreign peer'; END IF;
  PERFORM pg_temp.support_check(184,'pending but fully collected',jsonb_build_object('registration',result->'registration','payment',result->'payment','seat',result->'seat','remaining',result->'remaining'),'{"registration":"pending","payment":"paid_waiting_seat","seat":"waiting","remaining":"0"}');
  RESET ROLE;
  UPDATE public.tournament_registrations SET status='confirmed' WHERE id=rid;
  INSERT INTO public.game_tables(id,club_id,table_number) VALUES(physical,club,7);
  INSERT INTO public.table_sessions VALUES(session_id,physical,tour,club,NULL);
  INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
    VALUES(logical,tour,physical,physical,session_id,7);
  INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number)
    VALUES(entry,tour,player,1,'online','seated',seat,4);
  UPDATE public.tournament_entries SET registration_id=rid WHERE id=entry;
  INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
    VALUES(seat,tour,player,entry,physical,4,logical,session_id);
  INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,
    seat_id,seat_number,receipt_code,qr_payload,draw_type)
    VALUES(tour,entry,player,'TEST',physical,7,seat,4,'TEST-SEAT','{}','manual');
  PERFORM set_config('request.jwt.claim.sub',player::text,true);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.support_check(218,'missing proof seat',public.assistant_my_registration(club,rid)->'seat','"review"');
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  SET LOCAL ROLE authenticated;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'ticket_proof_missing' THEN RAISE EXCEPTION 'missing proof %',result; END IF;
  RESET ROLE;
  INSERT INTO public.fnb_settings VALUES(club,true);
  INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token) VALUES(club,physical,'fixture');
  PERFORM pg_temp.support_check(271,'menu without floor proof',to_jsonb(public.assistant_fnb_menu(club,111,81,ref,sent) IS NOT NULL),'false');
  INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
    to_seat_number,reason,draw_type,actor_user_id,metadata)
    VALUES(tour,entry,player,physical,7,4,'move','manual',owner_actor,
      jsonb_build_object('to_tournament_table_id',logical,'destination_session_id',session_id,
        'chip_count_at_move',30000,'receipt_code','TEST-SEAT'));
  SET LOCAL ROLE authenticated;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF NOT coalesce(result @> jsonb_build_object('ok',true,'table_number',7,'seat_number',4,
    'table_session_id',session_id,'seat_id',seat,'entry_id',entry),false)
  THEN RAISE EXCEPTION 'T219 seat tuple mismatch %',result; END IF;
  PERFORM pg_temp.support_check(219,'verified floor tuple',jsonb_build_object('ok',result->'ok','table_number',result->'table_number','seat_number',result->'seat_number'),'{"ok":true,"table_number":7,"seat_number":4}');
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  PERFORM pg_temp.support_check(220,'other club',result->'error','"actor_not_allowed"');
  PERFORM set_config('request.jwt.claim.sub',player::text,true);
  result:=public.assistant_my_registration(club,rid);
  IF (result @> '{"collection":"matched","payment":"confirmed","seat":"current","tableNumber":7,"seatNumber":4}') IS NOT TRUE OR result ? 'receipt_code' THEN RAISE EXCEPTION 'T185 player seat'; END IF;
  PERFORM pg_temp.support_check(185,'current seat',jsonb_build_object('payment',result->'payment','tableNumber',result->'tableNumber','seatNumber',result->'seatNumber'),'{"payment":"confirmed","tableNumber":7,"seatNumber":4}');
  -- Each mutation runs in a subtransaction. Verify both personal and Telegram
  -- readers, then roll back the synthetic drift before the next case.
  RESET ROLE;
  -- Extra T191 variants. Identical destinations must not identify two moves.
  FOR variant IN 1..3 LOOP
    BEGIN
      IF variant=1 THEN
        INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,
          to_seat_number,reason,draw_type,actor_user_id,metadata)
        SELECT tournament_id,entry_id,player_id,to_table_id,to_table_number,to_seat_number,
          reason,draw_type,actor_user_id,metadata FROM public.seat_assignment_history WHERE entry_id=entry;
      ELSE
        UPDATE public.seat_assignment_history SET metadata=metadata-'receipt_code',
          created_at=created_at+CASE WHEN variant=2 THEN interval '1 microsecond' ELSE interval '0' END
          WHERE entry_id=entry;
        IF variant=3 THEN
          UPDATE public.tournament_seats SET created_at=created_at-interval '1 microsecond' WHERE id=seat;
        END IF;
      END IF;
      SET LOCAL ROLE authenticated;
      result:=public.assistant_my_registration(club,rid);
      IF result->>'seat' IS DISTINCT FROM 'review' OR result ?| ARRAY['seatNumber','tableNumber']
        THEN RAISE EXCEPTION 'ambiguous web proof %',variant; END IF;
      RESET ROLE;
      SET LOCAL ROLE service_role;
      result:=public.assistant_ticket(club,111,81,ref,sent);
      IF result->>'seat' IS DISTINCT FROM 'review' OR result ?| ARRAY['seatNumber','tableNumber']
        THEN RAISE EXCEPTION 'ambiguous Telegram proof %',variant; END IF;
      RAISE SQLSTATE 'ZX001';
    EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
    END;
  END LOOP;
  FOR probe IN 186..195 LOOP
    BEGIN
      CASE probe
      WHEN 186 THEN UPDATE public.table_sessions SET closed_at=now() WHERE id=session_id;
      WHEN 187 THEN UPDATE public.tournament_seats SET is_active=false WHERE id=seat;
      WHEN 188 THEN UPDATE public.seat_draw_receipts SET cancelled_at=now() WHERE seat_id=seat;
      WHEN 189 THEN UPDATE public.tournament_entries SET seat_number=5 WHERE id=entry;
      WHEN 190 THEN UPDATE public.tournament_tables SET table_number=8 WHERE id=logical;
      WHEN 191 THEN UPDATE public.seat_assignment_history SET metadata=metadata-'destination_session_id' WHERE entry_id=entry;
      WHEN 192 THEN UPDATE public.seat_assignment_history SET metadata=metadata||'{"receipt_code":"STALE"}'::jsonb WHERE entry_id=entry;
      WHEN 193 THEN UPDATE public.seat_assignment_history SET metadata=metadata||'{"chip_count_at_move":"30000"}'::jsonb WHERE entry_id=entry;
      WHEN 194 THEN UPDATE public.seat_assignment_history SET metadata=metadata||'{"chip_count_at_move":2147483648}'::jsonb WHERE entry_id=entry;
      WHEN 195 THEN UPDATE public.seat_assignment_history SET metadata=metadata-'to_tournament_table_id' WHERE entry_id=entry;
      END CASE;
      IF NOT FOUND THEN RAISE EXCEPTION 'T% fixture absent',probe; END IF;
      SET LOCAL ROLE authenticated;
      result:=public.assistant_my_registration(club,rid);
      IF result->>'payment' IS DISTINCT FROM 'confirmed' OR result->>'seat' IS DISTINCT FROM 'review'
        OR result ?| ARRAY['seatNumber','tableNumber'] THEN RAISE EXCEPTION 'T% web',probe; END IF;
      web_state:=result->>'seat';
      RESET ROLE;
      SET LOCAL ROLE service_role;
      result:=public.assistant_ticket(club,111,81,ref,sent);
      IF result->>'payment' IS DISTINCT FROM 'confirmed' OR result->>'seat' IS DISTINCT FROM 'review'
        OR result ?| ARRAY['seatNumber','tableNumber'] THEN RAISE EXCEPTION 'T% Telegram',probe; END IF;
      RAISE SQLSTATE 'ZX001';
    EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
    END;
    PERFORM pg_temp.support_check(probe,'incomplete seat evidence',
      jsonb_build_object('web',web_state,'telegram',result->'seat','payment',result->'payment'),
      '{"web":"review","telegram":"review","payment":"confirmed"}');
    IF public.assistant_my_registration(club,rid)->>'seat' IS DISTINCT FROM 'current'
      THEN RAISE EXCEPTION 'T% restore',probe; END IF;
  END LOOP;
  SET LOCAL ROLE authenticated;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  PERFORM pg_temp.support_check(221,'player floor access',result->'error','"actor_not_allowed"');
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  RESET ROLE;
  INSERT INTO public.fnb_menu_items VALUES('91000000-0000-4000-8000-000000000003',club,'Tea',20000,true);
  SET LOCAL ROLE service_role;
  result:=public.assistant_fnb_menu(club,111,81,ref,sent);
  IF result IS DISTINCT FROM '{"tableNumber":7,"seatNumber":4,"items":[{"id":"91000000-0000-4000-8000-000000000003","name":"Tea","price":20000}]}'::jsonb
  OR public.assistant_fnb_menu(club,111,82,ref,sent) IS NOT NULL
  OR public.assistant_fnb_menu(club,111,81,ref,sent-300) IS NOT NULL
  OR has_function_privilege('service_role','public.assistant_fnb_destination(uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.assistant_fnb_menu_before_stock(uuid,bigint,bigint,text,bigint)','EXECUTE')
  OR has_function_privilege('authenticated','public.assistant_fnb_available(uuid,jsonb,boolean)','EXECUTE')
  OR has_function_privilege('service_role','public.assistant_fnb_priced_terms(uuid,jsonb,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'menu scope'; END IF;
  PERFORM pg_temp.support_check(272,'scoped menu',jsonb_build_object('table',result->'tableNumber','seat',result->'seatNumber','price',result#>'{items,0,price}'),'{"table":7,"seat":4,"price":20000}');
  RESET ROLE;

  SET LOCAL ROLE service_role;
  IF current_setting('fixture.food_http',true)='on' THEN RETURN; END IF;
  offer:=public.assistant_fnb_quote(club,111,81,ref,7,sent,cart);
  food_id:=(offer->>'id')::uuid;
  IF offer->>'total' IS DISTINCT FROM '40000' OR offer ? 'tokenId'
  OR public.assistant_fnb_quote(club,111,81,ref,7,sent,cart) IS DISTINCT FROM offer
  OR public.assistant_fnb_quote(club,111,81,ref,8,sent,cart||cart) IS NOT NULL
  THEN RAISE EXCEPTION 'quote scope'; END IF;
  PERFORM pg_temp.support_check(273,'wrong chat confirmation',jsonb_build_object(
    'total',offer->'total','accepted',public.assistant_fnb_confirm(club,111,82,food_id) IS NOT NULL),
    '{"total":40000,"accepted":false}');
  RESET ROLE;
  -- T274 supplemental: availability is checked both before and after quoting.
  DECLARE tea uuid:=(cart#>>'{0,menu_item_id}')::uuid; water uuid:=gen_random_uuid();
    second uuid:=gen_random_uuid(); mixed jsonb; count_before integer;
  BEGIN
    SELECT count(*) INTO count_before FROM public.assistant_fnb_quotes;
    UPDATE public.fnb_menu_items SET tracks_inventory=true WHERE id=tea;
    INSERT INTO public.fnb_ingredients VALUES(water,club,0,true);
    INSERT INTO public.fnb_recipe_items VALUES(club,tea,water,0.25);
    IF public.assistant_fnb_confirm(club,111,81,food_id) IS NOT NULL
      OR EXISTS(SELECT FROM public.fnb_orders) THEN RAISE EXCEPTION 'T274 sold out written'; END IF;
    IF public.assistant_fnb_menu(club,111,81,ref,sent)->'items' IS DISTINCT FROM '[]'::jsonb
      OR public.assistant_fnb_quote(club,111,81,ref,801,sent,cart) IS NOT NULL
      THEN RAISE EXCEPTION 'T272 sold out offered'; END IF;
    UPDATE public.fnb_ingredients SET on_hand=0.5;
    INSERT INTO public.fnb_menu_items VALUES(second,club,'Coffee',15000,true,true);
    IF jsonb_array_length(public.assistant_fnb_menu(club,111,81,ref,sent)->'items') IS DISTINCT FROM 1
      THEN RAISE EXCEPTION 'missing recipe'; END IF;
    INSERT INTO public.fnb_recipe_items VALUES(club,second,water,0.25);
    mixed:=cart||jsonb_build_array(jsonb_build_object('menu_item_id',second,'qty',1));
    IF jsonb_array_length(public.assistant_fnb_menu(club,111,81,ref,sent)->'items') IS DISTINCT FROM 2
      OR public.assistant_fnb_quote(club,111,81,ref,802,sent,mixed) IS NOT NULL
      THEN RAISE EXCEPTION 'shared ingredient shortage'; END IF;
    UPDATE public.fnb_ingredients SET is_active=false;
    IF public.assistant_fnb_quote(club,111,81,ref,803,sent,cart) IS NOT NULL THEN RAISE EXCEPTION 'inactive stock'; END IF;
    UPDATE public.fnb_ingredients SET is_active=true,club_id=gen_random_uuid();
    IF public.assistant_fnb_quote(club,111,81,ref,804,sent,cart) IS NOT NULL THEN RAISE EXCEPTION 'cross club stock'; END IF;
    UPDATE public.fnb_ingredients SET club_id=club,on_hand=0.75;
    IF (SELECT count(*) FROM public.assistant_fnb_quotes)<>count_before
      OR public.assistant_fnb_quote(club,111,81,ref,805,sent,mixed)->>'total' IS DISTINCT FROM '55000'
      OR public.assistant_fnb_confirm(club,111,81,food_id)->>'total' IS DISTINCT FROM '40000'
      OR (SELECT on_hand FROM public.fnb_ingredients WHERE id=water)<>0.75
      THEN RAISE EXCEPTION 'stock boundary or early debit'; END IF;
    RAISE SQLSTATE 'ZX274';
  EXCEPTION WHEN SQLSTATE 'ZX274' THEN NULL;
  END;
  UPDATE public.fnb_menu_items SET price_vnd=21000;
  PERFORM pg_temp.support_check(274,'changed menu price accepted',to_jsonb(public.assistant_fnb_confirm(club,111,81,food_id) IS NOT NULL),'false');
  UPDATE public.fnb_menu_items SET price_vnd=20000;
  UPDATE public.assistant_fnb_quotes SET expires_at=now() WHERE id=food_id;
  PERFORM pg_temp.support_check(275,'expired food quote accepted',to_jsonb(public.assistant_fnb_confirm(club,111,81,food_id) IS NOT NULL),'false');
  SET LOCAL ROLE service_role;
  food_id:=(public.assistant_fnb_quote(club,111,81,ref,9,sent,cart)->>'id')::uuid;
  receipt:=public.assistant_fnb_confirm(club,111,81,food_id);
  IF receipt->>'order' IS NULL OR public.assistant_fnb_confirm(club,111,81,food_id) IS DISTINCT FROM receipt
  THEN RAISE EXCEPTION 'receipt'; END IF;
  PERFORM pg_temp.support_check(276,'replayed food receipt',jsonb_build_object(
    'matched',receipt->>'quote'=food_id::text,'total',receipt->'total','method',receipt->'method'),
    '{"matched":true,"total":40000,"method":"cash"}');
  food_id:=(public.assistant_fnb_quote(club,111,81,ref,10,sent,cart)->>'id')::uuid;
  RESET ROLE;
  IF food_id IS NULL OR (SELECT count(*) FROM public.fnb_orders)<>1 THEN RAISE EXCEPTION 'duplicate'; END IF;
  PERFORM pg_temp.support_check(277,'orders after replay',to_jsonb((SELECT count(*) FROM public.fnb_orders)),'1');
  SET LOCAL ROLE service_role;
  result:=public.assistant_fnb_status(club,111,81,(receipt->>'quote')::uuid);
  IF (result @> '{"status":"pending","destination":"current","tableNumber":7,"seatNumber":4,"total":40000}') IS NOT TRUE
  OR public.assistant_fnb_status(club,111,82,(receipt->>'quote')::uuid) IS NOT NULL
  OR public.assistant_fnb_status(club,111,81,food_id)->>'status' IS DISTINCT FROM 'quoted'
  THEN RAISE EXCEPTION 'food status'; END IF;
  PERFORM pg_temp.support_check(278,'player food status',jsonb_build_object('status',result->'status','destination',result->'destination','seatNumber',result->'seatNumber','tableNumber',result->'tableNumber','total',result->'total'),'{"status":"pending","destination":"current","seatNumber":4,"tableNumber":7,"total":40000}');
  SET LOCAL ROLE authenticated;
  result:=public.assistant_fnb_service_location(club,(receipt->>'order')::uuid);
  PERFORM pg_temp.support_check(279,'staff location',jsonb_build_object(
    'location',result->'destination','totalVisible',result ? 'total','seat',result->'seatNumber','table',result->'tableNumber'),
    '{"location":"current","totalVisible":false,"seat":4,"table":7}');
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  BEGIN
    PERFORM public.assistant_fnb_service_location(club,(receipt->>'order')::uuid);
  RAISE EXCEPTION 'wrong staff'; EXCEPTION WHEN insufficient_privilege THEN
      PERFORM pg_temp.support_check(280,'foreign staff SQLSTATE',to_jsonb(SQLSTATE),'"42501"');
  END;
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  RESET ROLE;
  PERFORM pg_temp.support_check(281,'pending kitchen items',public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid]),'{}');
  -- Each mutation starts from the same pending order and rolls back independently.
  FOR probe IN 293..300 LOOP
    BEGIN
      CASE probe
        WHEN 293 THEN UPDATE public.fnb_orders SET guest_seat=5;
        WHEN 294 THEN UPDATE public.fnb_orders SET table_ref=gen_random_uuid();
        WHEN 295 THEN UPDATE public.fnb_orders SET qr_token_id=gen_random_uuid();
        WHEN 296 THEN UPDATE public.fnb_table_qr_tokens SET revoked_at=now() WHERE club_id=club;
        WHEN 297 THEN UPDATE public.fnb_table_qr_tokens SET is_active=false WHERE club_id=club;
        WHEN 298 THEN UPDATE public.fnb_orders SET guest_seat=NULL;
        WHEN 299 THEN UPDATE public.fnb_orders SET table_ref=NULL;
        WHEN 300 THEN UPDATE public.fnb_orders SET qr_token_id=NULL;
      END CASE;
      IF NOT FOUND THEN RAISE EXCEPTION 'T% no mutation',probe; END IF;
      SET LOCAL ROLE authenticated;
      result:=public.assistant_fnb_service_location(club,(receipt->>'order')::uuid);
      IF result->>'destination' IS DISTINCT FROM 'review' OR result ?| ARRAY['tableNumber','seatNumber','total']
      THEN RAISE EXCEPTION 'T% unsafe staff destination',probe; END IF;
      staff_state:=result->>'destination';
      SET LOCAL ROLE service_role;
      result:=public.assistant_fnb_status(club,111,81,(receipt->>'quote')::uuid);
      IF result->>'destination' IS DISTINCT FROM 'review' OR result ?| ARRAY['tableNumber','seatNumber']
      THEN RAISE EXCEPTION 'T% unsafe customer destination',probe; END IF;
      RAISE SQLSTATE 'ZX003';
    EXCEPTION WHEN SQLSTATE 'ZX003' THEN NULL;
    END;
    PERFORM pg_temp.support_check(probe,'destination after mismatch',
      jsonb_build_object('staff',staff_state,'player',result->'destination'),
      '{"staff":"review","player":"review"}');
  END LOOP;
  RAISE NOTICE 'T293-T300 checked mismatched and missing order location and revoked or inactive QR';
  UPDATE public.fnb_orders SET status='paid';
  SET LOCAL ROLE authenticated;
  IF public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid,gen_random_uuid()]) IS DISTINCT FROM jsonb_build_object(receipt->>'order','current')
  THEN RAISE EXCEPTION 'kitchen current'; END IF;
  PERFORM pg_temp.support_check(282,'paid kitchen destination',public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid])->(receipt->>'order'),'"current"');
  PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
  BEGIN
    PERFORM public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid]);
  RAISE EXCEPTION 'wrong kitchen'; EXCEPTION WHEN insufficient_privilege THEN
      PERFORM pg_temp.support_check(283,'foreign kitchen SQLSTATE',to_jsonb(SQLSTATE),'"42501"');
  END;
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  RESET ROLE;
  UPDATE public.fnb_settings SET guest_order_enabled=false;
  PERFORM pg_temp.support_check(284,'guest ordering disabled menu visible',to_jsonb(public.assistant_fnb_menu(club,111,81,ref,sent) IS NOT NULL),'false');
  UPDATE public.fnb_settings SET guest_order_enabled=true;
  UPDATE public.tournament_entries SET seat_id=gen_random_uuid() WHERE id=entry;
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  PERFORM pg_temp.support_check(222,'moved ticket',result->'error','"ticket_not_current"');
  result:=public.assistant_fnb_confirm(club,111,81,food_id);
  PERFORM pg_temp.support_check(285,'confirmation after move',jsonb_build_object(
    'accepted',result IS NOT NULL,'orders',(SELECT count(*) FROM public.fnb_orders)),
    '{"accepted":false,"orders":1}');
  PERFORM pg_temp.support_check(286,'moved guest menu visible',to_jsonb(public.assistant_fnb_menu(club,111,81,ref,sent) IS NOT NULL),'false');
  result:=public.assistant_fnb_service_location(club,(receipt->>'order')::uuid);
  PERFORM pg_temp.support_check(287,'staff after move',jsonb_build_object('location',result->'destination','coordinates',result ?| ARRAY['seatNumber','tableNumber']),'{"location":"review","coordinates":false}');
  result:=public.assistant_fnb_status(club,111,81,(receipt->>'quote')::uuid);
  PERFORM pg_temp.support_check(288,'player after move',jsonb_build_object('location',result->'destination','coordinates',result ?| ARRAY['seatNumber','tableNumber']),'{"location":"review","coordinates":false}');
  IF public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid]) IS DISTINCT FROM jsonb_build_object(receipt->>'order','review')
  OR (SELECT count(*) FROM public.fnb_orders)<>1 THEN RAISE EXCEPTION 'kitchen review'; END IF;
  PERFORM pg_temp.support_check(289,'kitchen after move',public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid])->(receipt->>'order'),'"review"');
  UPDATE public.fnb_orders SET status='shipped';
  PERFORM pg_temp.support_check(290,'shipped kitchen items',public.assistant_kitchen_review(club,ARRAY[(receipt->>'order')::uuid]),'{}');
  result:=public.assistant_fnb_status(club,111,81,(receipt->>'quote')::uuid);
  PERFORM pg_temp.support_check(291,'shipped status',jsonb_build_object('status',result->'status','location',result ?| ARRAY['seatNumber','tableNumber','destination']),'{"status":"shipped","location":false}');
  UPDATE public.tournament_entries SET seat_id=seat WHERE id=entry;
  UPDATE public.table_sessions SET closed_at=now() WHERE id=session_id;
  PERFORM pg_temp.support_check(223,'owner personal read',to_jsonb(public.assistant_my_registration(club,rid) IS NOT NULL),'false');
  PERFORM set_config('request.jwt.claim.sub',player::text,true);
  result:=public.assistant_my_registration(club,rid);
  PERFORM pg_temp.support_check(224,'closed table session',jsonb_build_object(
    'seat',result->'seat','coordinates',result ?| ARRAY['seatNumber','tableNumber']), '{"seat":"review","coordinates":false}');
  PERFORM public.assistant_unlink(club,binding);
  PERFORM pg_temp.support_check(292,'food status visible after unlink',to_jsonb(public.assistant_fnb_status(club,111,81,(receipt->>'quote')::uuid) IS NOT NULL),'false');
  PERFORM pg_temp.support_check(225,'unlinked read',to_jsonb(public.assistant_linked_registration(club,111,81,binding,rid) IS NOT NULL),'false');
  PERFORM set_config('request.jwt.claim.sub',owner_actor::text,true);
  result := public.get_current_floor_seat_ticket_v1(tour,entry,seat);
  IF result->>'error' IS DISTINCT FROM 'ticket_not_current' THEN RAISE EXCEPTION 'closed session accepted'; END IF;
END $$;
\if :{?food_http}
COMMIT;
\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
\i supabase/pending-migrations/20270129000023_assistant_reentry.sql
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000026_assistant_journey_status.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000035_assistant_bundle_selection.sql
\i supabase/pending-migrations/20270129000036_assistant_bundle_food_validation.sql
\i supabase/pending-migrations/20270129000037_assistant_bundle_registration_conflict.sql
\i supabase/pending-migrations/20270129000043_assistant_bundle_confirmation_scope.sql
\i supabase/pending-migrations/20270129000044_assistant_bundle_cancel.sql
\i supabase/pending-migrations/20270129000042_assistant_journey_cancel.sql
\i supabase/pending-migrations/20270129000045_assistant_arrivals.sql
\i supabase/pending-migrations/20270129000046_assistant_arrival_withdraw.sql
\i supabase/pending-migrations/20270129000047_assistant_arrival_privacy.sql
\i supabase/pending-migrations/20270129000049_assistant_service_cancellations.sql
\i supabase/pending-migrations/20270129000050_assistant_service_receipts.sql
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;

INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
VALUES('92000000-0000-4000-8000-000000000001',gen_random_uuid(),'room','Twin',now()+interval '1 day',1,500);
SELECT public.assistant_journey_quote(club_id,111,81,99,floor(extract(epoch FROM statement_timestamp()))::bigint,ARRAY[id]) IS NOT NULL
FROM public.assistant_inventory;
\else
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS T271-T300 including sold-out, missing recipe, shared stock, inactive, tenant, boundary and no early debit';
SELECT 'T181-T195 verified personal registration, partial, refund, paid waiting and Floor reader: current tuple, missing proof, wrong club, player, relocated entry and closed session';
\i tests/assistant/registration.pg17.sql
\i supabase/pending-migrations/20270129000022_assistant_registration_options.sql
\i tests/assistant/bundle.pg17.sql
\endif
