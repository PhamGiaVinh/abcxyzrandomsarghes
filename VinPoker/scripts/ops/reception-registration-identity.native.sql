-- Owned TEST only. No registration/payment constructor; all effects roll back.
-- Supply club_id, intent_id, other_intent_id, actor_a, actor_b, customer_actor, foreign_actor.
-- JWT claims below are native fixtures, NOT genuine GoTrue/Storage/App proof.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')NOT IN('vinpoker-owned-v03-registration-identity-final-native-20261209','vinpoker-owned-v03-registration-identity-canonical-business-base-20261209')
 THEN RAISE EXCEPTION 'owned_registration_identity_fixture_required';END IF;
END $$;
SELECT set_config('vp.identity.club',:'club_id',true),set_config('vp.identity.intent',:'intent_id',true),
 set_config('vp.identity.other_intent',:'other_intent_id',true),set_config('vp.identity.a',:'actor_a',true),
 set_config('vp.identity.b',:'actor_b',true),set_config('vp.identity.customer',:'customer_actor',true),set_config('vp.identity.foreign',:'foreign_actor',true);
CREATE TEMP TABLE identity_test_results(name text NOT NULL);
CREATE FUNCTION pg_temp.identity_check(value boolean,label text)RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'identity_test_failed: %',label;END IF;INSERT INTO pg_temp.identity_test_results VALUES(label);END $$;
CREATE FUNCTION pg_temp.identity_actor(actor uuid,sid_override uuid DEFAULT NULL)RETURNS void LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
 SELECT id INTO sid FROM auth.sessions WHERE user_id=actor ORDER BY created_at DESC LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'identity_test_existing_session_required';END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',coalesce(sid_override,sid),
  'exp',extract(epoch FROM clock_timestamp())+600)::text,true);
END $$;
-- Native simulation of the trusted Storage final transaction, never a real-file proof.
CREATE FUNCTION pg_temp.identity_backend_object(upload uuid,owner_id uuid,metadata jsonb)RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE old_role text:=current_setting('role',true);old_claims text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);old_claim_role text:=current_setting('request.jwt.claim.role',true);object_id uuid;
BEGIN
 PERFORM set_config('role','service_role',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role','exp',extract(epoch FROM clock_timestamp())+600)::text,true);
 INSERT INTO storage.objects(bucket_id,name,owner_id,metadata)VALUES('reception-registration-identities',upload||'.jpg',owner_id::text,metadata)RETURNING id INTO object_id;
 SET CONSTRAINTS storage.publish_registration_identity_portrait IMMEDIATE;
 IF current_setting('request.jwt.claims',true)::jsonb->>'role'IS DISTINCT FROM'service_role'OR nullif(current_setting('request.jwt.claim.sub',true),'')IS NOT NULL
 OR current_setting('request.jwt.claim.role',true)IS DISTINCT FROM'service_role'
 THEN RAISE EXCEPTION 'native_backend_context_leaked';END IF;
 SET CONSTRAINTS storage.publish_registration_identity_portrait DEFERRED;
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(old_claim_role,''),true);
 PERFORM set_config('role',old_role,true);RETURN object_id;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(old_claim_role,''),true);
 PERFORM set_config('role',old_role,true);RAISE;
END $$;
CREATE FUNCTION pg_temp.identity_money(subject uuid)RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('intent',to_jsonb(i),'quota',t.free_rake_used,
  'movements',(SELECT jsonb_agg(to_jsonb(m)ORDER BY m.id)FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id),
  'allocations',(SELECT jsonb_agg(to_jsonb(a)ORDER BY to_jsonb(a)::text)FROM private.v04_allocations_v1 a WHERE a.intent_id=i.id),
  'commits',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.intent_id)FROM private.v04_commits_v1 c WHERE c.intent_id=i.id),
  'registrations',(SELECT jsonb_agg(to_jsonb(r)ORDER BY r.id)FROM public.tournament_registrations r WHERE r.player_id=i.player_id AND r.tournament_id=i.tournament_id),
  'entries',(SELECT count(*)FROM public.tournament_entries e WHERE e.tournament_id=i.tournament_id),
  'members',(SELECT md5(coalesce(jsonb_agg(to_jsonb(m)ORDER BY id),'[]'::jsonb)::text)FROM public.club_members m),
  'notices',(SELECT md5(coalesce(jsonb_agg(to_jsonb(n)ORDER BY id),'[]'::jsonb)::text)FROM public.notifications n))
 FROM private.v04_intents_v1 i JOIN public.tournaments t ON t.id=i.tournament_id WHERE i.id=subject
$$;
-- Adversarial temporary permissive policies: candidate restrictive fences must win.
CREATE POLICY identity_test_broad_objects ON storage.objects FOR ALL TO authenticated
 USING(bucket_id='reception-registration-identities')WITH CHECK(bucket_id='reception-registration-identities');
CREATE POLICY identity_test_broad_bucket ON storage.buckets FOR ALL TO authenticated
 USING(id='reception-registration-identities')WITH CHECK(id='reception-registration-identities');
DO $test$
DECLARE club uuid:=current_setting('vp.identity.club')::uuid;subject uuid:=current_setting('vp.identity.intent')::uuid;
 a uuid:=current_setting('vp.identity.a')::uuid;b uuid:=current_setting('vp.identity.b')::uuid;
 req uuid:=gen_random_uuid();photo uuid:=gen_random_uuid();cancel_req uuid:=gen_random_uuid();session_req uuid:=gen_random_uuid();new_sid uuid:=gen_random_uuid();
 first_receipt jsonb;photo_receipt jsonb;packet jsonb;prepared jsonb;page1 jsonb;page2 jsonb;before_money jsonb:=pg_temp.identity_money(subject);
 before_old_money jsonb:=pg_temp.identity_money(current_setting('vp.identity.other_intent')::uuid);n integer;i integer;revision integer;role_name text;held_sig text;
BEGIN
 IF EXISTS(SELECT 1 FROM private.reception_registration_identities_v1 WHERE intent_id=subject)THEN RAISE EXCEPTION 'identity_test_clean_subject_required';END IF;
 PERFORM pg_temp.identity_actor(a);
 packet:=public.get_reception_registration_identity_v1(club,subject);
 PERFORM pg_temp.identity_check((packet#>>'{profile,revision}')::integer=0 AND packet#>'{profile,cccd}'='null'::jsonb
  AND jsonb_array_length(packet->'events')=0,'unseen request has explicit empty private identity');
 first_receipt:=public.save_reception_registration_identity_v1(club,subject,req,0,'000 000 000 001','TEST distinguishing note','TEST details');
 PERFORM pg_temp.identity_check(first_receipt->>'state'='saved'AND first_receipt#>>'{after,cccd}'='000000000001'
  AND(first_receipt#>>'{after,revision}')::integer=1 AND first_receipt->>'player_id'=(SELECT player_id::text FROM private.v04_intents_v1 WHERE id=subject),'details belong to exact existing player and intent');
 PERFORM pg_temp.identity_check(public.save_reception_registration_identity_v1(club,subject,req,0,'000000000001','TEST distinguishing note','TEST details')=first_receipt,'same normalized request replays exact original receipt');
 BEGIN PERFORM public.save_reception_registration_identity_v1(club,subject,req,0,'000000000002','TEST distinguishing note','TEST details');RAISE EXCEPTION 'expected conflict';EXCEPTION WHEN SQLSTATE 'PT409'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'changed same-key payload is refused');
 BEGIN PERFORM public.save_reception_registration_identity_v1(club,subject,req,0,'000000000001','TEST distinguishing note','TEST details',true);RAISE EXCEPTION 'expected mode conflict';EXCEPTION WHEN SQLSTATE 'PT409'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'one request key cannot switch details to photo');
 BEGIN PERFORM public.save_reception_registration_identity_v1(club,subject,gen_random_uuid(),0,NULL,'TEST stale','TEST stale');RAISE EXCEPTION 'expected stale';EXCEPTION WHEN SQLSTATE 'PT409'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'stale revision cannot overwrite current details');
 BEGIN PERFORM public.save_reception_registration_identity_v1(club,subject,gen_random_uuid(),1,'invalid','TEST','TEST');RAISE EXCEPTION 'expected invalid';EXCEPTION WHEN SQLSTATE '22023'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'invalid identity number is rejected');
 packet:=public.lookup_reception_registrations_v1(club,'000 000 000 001');
 PERFORM pg_temp.identity_check(jsonb_array_length(packet->'rows')=1 AND packet#>>'{rows,0,intent_id}'=subject::text AND NOT(packet#>'{rows,0}'?'cccd'),'exact current private CCCD finds request without projecting CCCD');
 PERFORM pg_temp.identity_actor(b);
 PERFORM pg_temp.identity_check(public.get_reception_registration_identity_request_v1(club,subject,req)IS NULL,'other staff cannot recover actor-only command');
 PERFORM pg_temp.identity_check((public.get_reception_registration_identity_v1(club,subject)#>>'{profile,revision}')::integer=1,'later authorized staff can read the same private identity');
 PERFORM pg_temp.identity_actor(a);
 prepared:=public.save_reception_registration_identity_v1(club,subject,photo,1,'000000000002','TEST photo note','TEST photo',true);
 PERFORM pg_temp.identity_check(prepared->>'state'='prepared'AND(prepared->>'can_retry')::boolean,'photo request captures current session and original payload');
 PERFORM pg_temp.identity_check((prepared->>'expires_at')::timestamptz<=to_timestamp((auth.jwt()->>'exp')::double precision),'capture cannot outlive the access token that authorized preparation');
 PERFORM pg_temp.identity_check((public.get_reception_registration_identity_v1(club,subject)#>>'{profile,revision}')::integer=1,'preparation does not partially publish details');
 PERFORM set_config('storage.operation','object.upload',true);
 BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO storage.objects(bucket_id,name,owner_id,metadata)VALUES('reception-registration-identities',photo||'.jpg',a::text,'{"mimetype":"image/jpeg","contentLength":64}');
  EXECUTE 'RESET ROLE';RAISE EXCEPTION 'native permission probe rollback' USING ERRCODE='VP001';
 EXCEPTION WHEN SQLSTATE'VP001'THEN NULL;END;
 PERFORM pg_temp.identity_check(NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='reception-registration-identities'AND name=photo||'.jpg')
  AND(public.get_reception_registration_identity_request_v1(club,subject,photo)->>'state')='prepared','rollback-only Storage permission probe does not publish or reject missing final metadata');
 BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  INSERT INTO storage.objects(bucket_id,name,owner_id,metadata)VALUES('reception-registration-identities',photo||'.jpg',a::text,'{"mimetype":"image/jpeg","size":64}');
  SET CONSTRAINTS storage.publish_registration_identity_portrait IMMEDIATE;
  RAISE EXCEPTION 'expected client finalize denial';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(true,'authenticated direct object commit cannot finalize a captured portrait');
 BEGIN PERFORM pg_temp.identity_backend_object(photo,b,'{"mimetype":"image/jpeg","size":64}');RAISE EXCEPTION 'expected owner denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'wrong owner upload cannot publish private identity');
 BEGIN PERFORM pg_temp.identity_backend_object(photo,a,'{"mimetype":"application/pdf","size":64}');RAISE EXCEPTION 'expected mime denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'non-JPEG object cannot publish identity');
 new_sid:=pg_temp.identity_backend_object(photo,a,'{"mimetype":"image/jpeg","size":64}');
 photo_receipt:=public.get_reception_registration_identity_request_v1(club,subject,photo);
 PERFORM pg_temp.identity_check(photo_receipt->>'state'='saved'AND photo_receipt#>>'{after,portrait_id}'=photo::text
  AND photo_receipt#>>'{after,cccd}'='000000000002'AND(photo_receipt#>>'{after,revision}')::integer=2,'object publication atomically commits portrait and its captured details');
 PERFORM pg_temp.identity_check(public.get_reception_registration_identity_request_v1(club,subject,req)=first_receipt,'later photo does not rewrite earlier immutable receipt');
 PERFORM pg_temp.identity_check(public.save_reception_registration_identity_v1(club,subject,photo,1,'000000000002','TEST photo note','TEST photo',true)=photo_receipt,'same photo request recovers published receipt without a second effect');
 PERFORM set_config('storage.operation','object.get_authenticated',true);
 EXECUTE 'SET LOCAL ROLE authenticated';SELECT count(*)INTO n FROM storage.objects WHERE bucket_id='reception-registration-identities';EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=1,'current authorized actor can select authenticated private image');
 PERFORM set_config('storage.operation','object.sign',true);
 EXECUTE 'SET LOCAL ROLE authenticated';SELECT count(*)INTO n FROM storage.objects WHERE bucket_id='reception-registration-identities';EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0,'signing cannot borrow authenticated download policy');
 PERFORM set_config('storage.operation','object.list',true);
 EXECUTE 'SET LOCAL ROLE authenticated';SELECT count(*)INTO n FROM storage.objects WHERE bucket_id='reception-registration-identities';EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0,'object listing cannot enumerate private photos');
 PERFORM set_config('storage.operation','object.upload',true);
 EXECUTE 'SET LOCAL ROLE authenticated';UPDATE storage.objects SET metadata='{}'WHERE bucket_id='reception-registration-identities';GET DIAGNOSTICS n=ROW_COUNT;EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0,'restrictive update fence wins over broad permissive policy');
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN DELETE FROM storage.objects WHERE bucket_id='reception-registration-identities';GET DIAGNOSTICS n=ROW_COUNT;EXCEPTION WHEN insufficient_privilege THEN n:=0;END;
 EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0 AND EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='reception-registration-identities'AND name=photo||'.jpg'),'native client deletion is denied without bypassing Storage protect_delete');
 EXECUTE 'SET LOCAL ROLE authenticated';UPDATE storage.buckets SET public=true WHERE id='reception-registration-identities';GET DIAGNOSTICS n=ROW_COUNT;EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0,'client cannot make private bucket public');
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN DELETE FROM storage.buckets WHERE id='reception-registration-identities';GET DIAGNOSTICS n=ROW_COUNT;EXCEPTION WHEN insufficient_privilege THEN n:=0;END;
 EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0 AND EXISTS(SELECT 1 FROM storage.buckets WHERE id='reception-registration-identities'AND NOT public),'client cannot delete private identity bucket');
 prepared:=public.save_reception_registration_identity_v1(club,subject,cancel_req,2,'000000000003','TEST cancel','TEST cancel',true);
 packet:=public.cancel_reception_registration_identity_v1(club,subject,cancel_req);
 PERFORM pg_temp.identity_check(packet->>'state'='cancelled'AND NOT(packet->>'can_retry')::boolean,'cancel unpublished capture without changing current identity');
 PERFORM pg_temp.identity_check(public.save_reception_registration_identity_v1(club,subject,cancel_req,2,'000000000003','TEST cancel','TEST cancel',true)=packet,'cancelled key cannot become a new effect');
 PERFORM pg_temp.identity_check(public.cancel_reception_registration_identity_v1(club,subject,photo)=photo_receipt,'late cancel cannot undo published receipt');
 prepared:=public.save_reception_registration_identity_v1(club,subject,session_req,2,'000000000003','TEST session','TEST session',true);
 new_sid:=gen_random_uuid();INSERT INTO auth.sessions(id,user_id,created_at,updated_at)VALUES(new_sid,a,clock_timestamp(),clock_timestamp());
 PERFORM pg_temp.identity_actor(a,new_sid);
 packet:=public.get_reception_registration_identity_request_v1(club,subject,session_req);
 PERFORM pg_temp.identity_check(packet->>'state'='prepared'AND NOT(packet->>'can_retry')::boolean,'new session may recover but cannot publish old captured upload');
 packet:=public.cancel_reception_registration_identity_v1(club,subject,session_req);
 PERFORM pg_temp.identity_check(packet->>'state'='cancelled','same actor new session can cancel an unpublished old capture');
 BEGIN UPDATE private.reception_registration_identity_events_v1 SET receipt='{}'WHERE actor_id=a AND request_id=req;RAISE EXCEPTION 'expected immutable';EXCEPTION WHEN SQLSTATE '55000'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'audit receipt is immutable even through owner SQL');
 BEGIN UPDATE private.reception_registration_identity_portraits_v1 SET payload='{}'WHERE id=photo;RAISE EXCEPTION 'expected capture immutable';EXCEPTION WHEN SQLSTATE '55000'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'captured publication payload cannot be rewritten');
 FOR i IN 1..31 LOOP PERFORM public.save_reception_registration_identity_v1(club,subject,gen_random_uuid(),i+1,'000000000002','TEST history '||i,'TEST history');END LOOP;
 page1:=public.get_reception_registration_identity_v1(club,subject);
 page2:=public.get_reception_registration_identity_v1(club,subject,page1->'next_cursor');
 PERFORM pg_temp.identity_check(jsonb_array_length(page1->'events')=30 AND(page1->>'has_more')::boolean AND jsonb_array_length(page2->'events')=3
  AND NOT(page2->>'has_more')::boolean,'history is bounded and keyset pages retain all33 events');
 PERFORM pg_temp.identity_check((SELECT count(DISTINCT e->>'id')FROM jsonb_array_elements((page1->'events')||(page2->'events'))e)=33,'history pages have no duplicate effects');
 BEGIN PERFORM public.get_reception_registration_identity_v1(club,subject,jsonb_set(page1->'next_cursor','{intent_id}',to_jsonb(current_setting('vp.identity.other_intent'))));RAISE EXCEPTION 'expected cursor denial';EXCEPTION WHEN SQLSTATE '22023'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'history cursor cannot switch intent scope');
 BEGIN PERFORM public.get_reception_registration_identity_v1(club,current_setting('vp.identity.other_intent')::uuid);RAISE EXCEPTION 'expected foreign subject';EXCEPTION WHEN SQLSTATE 'P0002'THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'same staff club cannot borrow another club intent');
 PERFORM pg_temp.identity_actor(current_setting('vp.identity.customer')::uuid);
 BEGIN PERFORM public.get_reception_registration_identity_v1(club,subject);RAISE EXCEPTION 'expected customer denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'customer does not acquire private reception permission from a registration');
 PERFORM set_config('storage.operation','object.get_authenticated',true);
 EXECUTE 'SET LOCAL ROLE authenticated';SELECT count(*)INTO n FROM storage.objects WHERE bucket_id='reception-registration-identities';EXECUTE 'RESET ROLE';
 PERFORM pg_temp.identity_check(n=0,'customer cannot download private reception photo');
 PERFORM pg_temp.identity_actor(current_setting('vp.identity.foreign')::uuid);
 BEGIN PERFORM public.get_reception_registration_identity_v1(club,subject);RAISE EXCEPTION 'expected foreign denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'other club owner cannot read private identity');
 PERFORM pg_temp.identity_actor(a,gen_random_uuid());
 BEGIN PERFORM public.get_reception_registration_identity_v1(club,subject);RAISE EXCEPTION 'expected invalid session';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM pg_temp.identity_check(true,'unknown session cannot read identity');
 PERFORM pg_temp.identity_actor(a);
 FOR role_name IN SELECT unnest(ARRAY['anon','authenticated','service_role'])LOOP
  PERFORM pg_temp.identity_check(NOT has_table_privilege(role_name,'private.reception_registration_identities_v1','SELECT,INSERT,UPDATE,DELETE')
   AND NOT has_table_privilege(role_name,'private.reception_registration_identity_events_v1','SELECT,INSERT,UPDATE,DELETE')
   AND NOT has_table_privilege(role_name,'private.reception_registration_identity_portraits_v1','SELECT,INSERT,UPDATE,DELETE'),'private tables closed to '||role_name);
 END LOOP;
 FOREACH held_sig IN ARRAY ARRAY['public.get_reception_registration_identity_v1(uuid,uuid,jsonb)','public.save_reception_registration_identity_v1(uuid,uuid,uuid,integer,text,text,text,boolean)','public.get_reception_registration_identity_request_v1(uuid,uuid,uuid)','public.cancel_reception_registration_identity_v1(uuid,uuid,uuid)']LOOP
  EXECUTE 'REVOKE EXECUTE ON FUNCTION '||held_sig||' FROM authenticated';
  BEGIN PERFORM public.get_reception_registration_identity_v1(club,subject);RAISE EXCEPTION 'expected hold';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  PERFORM pg_temp.identity_check(true,'partial capability HOLD stops identity API: '||held_sig);
  BEGIN PERFORM public.lookup_reception_registrations_v1(club,'000000000002');RAISE EXCEPTION 'expected private search unavailable';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
  PERFORM pg_temp.identity_check(true,'partial capability HOLD reports private CCCD search unavailable: '||held_sig);
  PERFORM pg_temp.identity_check(NOT private.registration_identity_read_allowed_v1(photo||'.jpg'),'partial capability HOLD stops private image: '||held_sig);
  PERFORM pg_temp.identity_check(jsonb_array_length(public.lookup_reception_registrations_v1(club,(SELECT reference_code FROM private.v04_intents_v1 WHERE id=subject))->'rows')=1,'partial capability HOLD retains ordinary VINQ lookup: '||held_sig);
  EXECUTE 'GRANT EXECUTE ON FUNCTION '||held_sig||' TO authenticated';
 END LOOP;
 PERFORM pg_temp.identity_check(pg_temp.identity_money(subject)=before_money AND pg_temp.identity_money(current_setting('vp.identity.other_intent')::uuid)=before_old_money,'money quota registration entries membership and notifications remain unchanged');
END $test$;
SELECT jsonb_build_object('status','SCOPED_NATIVE_REGISTRATION_IDENTITY_BEHAVIOR_PASS','checks',count(*),'results',jsonb_agg(name ORDER BY name))FROM pg_temp.identity_test_results;
ROLLBACK;
