\set ON_ERROR_STOP on
-- Disposable integrated fixture through 4864 with two synthetic clubs and auth.uid from sub.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'vinpoker_ops_146a' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 THEN RAISE EXCEPTION 'local test database only'; END IF;
END $$;
INSERT INTO auth.users(id) VALUES(u(41)),(u(42));
INSERT INTO staff(id,club_id,user_id,full_name,department,status)
 VALUES(u(31),u(1),u(41),'A1','service','active'),(u(32),u(1),u(42),'A2','service','active'),
 (u(33),u(2),u(41),'B1','service','active'),(u(34),u(2),u(42),'B2','service','active');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000041';
SELECT work_send_v1(u(1),'dm:'||u(42),repeat('A',200),u(311)) AS root,
 work_send_v1(u(1),'dept:service','Service',u(312)) AS dept,
 work_send_v1(u(2),'dm:'||u(42),'Other club',u(313)) AS other \gset
SELECT set_config('test.root', :'root', true),set_config('test.dept', :'dept', true),set_config('test.other', :'other', true);
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000042';
DO $$
DECLARE root bigint:=current_setting('test.root')::bigint; room text:='dm:'||u(41);
 n bigint; plain bigint; q jsonb; invalid bigint;
BEGIN
 n:=work_reply_v1(u(1),room,'Answer',u(314),root);
 IF n IS DISTINCT FROM work_reply_v1(u(1),room,'Answer',u(314),root)
 THEN RAISE EXCEPTION 'duplicate'; END IF;
 FOREACH invalid IN ARRAY ARRAY[current_setting('test.dept')::bigint,current_setting('test.other')::bigint,-1::bigint,NULL] LOOP
  BEGIN PERFORM work_reply_v1(u(1),room,'Wrong target',u(315),invalid);RAISE EXCEPTION 'source scope';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 plain:=work_send_v1(u(1),room,'Plain',u(316));
 BEGIN PERFORM work_reply_v1(u(1),room,'Plain',u(316),root);RAISE EXCEPTION 'plain converted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM work_reply_v1(u(1),room,'Answer',u(314),plain);RAISE EXCEPTION 'retargeted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM work_reply_v1(u(1),room,'Changed',u(314),root);RAISE EXCEPTION 'body changed';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 q:=work_page_v2(u(1),room);
 IF jsonb_array_length(q)<>3 OR q->1->'reply' IS DISTINCT FROM
    jsonb_build_object('seq',root,'body',repeat('A',160),'name','A1','mine',false)
    OR q->2->'reply' IS DISTINCT FROM 'null'::jsonb
    OR jsonb_array_length(work_page_v2(u(1),room,n))<>1
    OR work_page_v1(u(1),room)->1 ? 'reply'
 THEN RAISE EXCEPTION 'reply fields'; END IF;
 BEGIN PERFORM 1 FROM private.work_reply_v1; RAISE EXCEPTION 'direct access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000041';
DO $$ DECLARE r text:='dm:'||u(42); q jsonb; BEGIN
 q:=work_page_v2(u(1),r);
 IF q->1->'reply'->'mine' IS DISTINCT FROM 'true'::jsonb OR q->1->'request' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'actor context'; END IF;
 FOR i IN 1..61 LOOP PERFORM work_send_v1(u(1),r,'filler',gen_random_uuid()); END LOOP;
 PERFORM work_reply_v1(u(1),r,'Older source',u(317),current_setting('test.root')::bigint);
 q:=work_page_v2(u(1),r);
 IF jsonb_array_length(q)<>60 OR q->59->'reply'->>'body' IS DISTINCT FROM repeat('A',160)
 THEN RAISE EXCEPTION 'past page'; END IF;
END $$;
RESET ROLE;
UPDATE staff SET status='inactive' WHERE id=u(32);
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000042';
DO $$DECLARE r text:='dm:'||u(41); BEGIN
 BEGIN PERFORM work_page_v2(u(1),r); RAISE EXCEPTION 'revoked read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM work_reply_v1(u(1),r,'Answer',u(314),current_setting('test.root')::bigint); RAISE EXCEPTION 'revoked replay';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF work_page_v2(u(2),r)->0->>'body' IS DISTINCT FROM 'Other club' THEN RAISE EXCEPTION 'club B'; END IF;
END $$;
ROLLBACK;
