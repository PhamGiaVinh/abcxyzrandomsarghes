\i tests/assistant/knowledge.pg17.sql
RESET ROLE;
-- Disposable stand-ins for the archived marketing schema and scheduler.
CREATE TABLE public.marketing_posts(id uuid PRIMARY KEY,club_id uuid,created_by uuid,source_kind text DEFAULT 'manual',
 source_ref jsonb,title text,body text,channels jsonb DEFAULT '["telegram"]',media_urls jsonb DEFAULT '[]',
 hashtags text[] DEFAULT '{}',utm jsonb,status text DEFAULT 'draft',updated_at timestamptz DEFAULT now(),
 scheduled_at timestamptz,claimed_at timestamptz,approved_at timestamptz,approved_by uuid,compliance_status text);
CREATE TABLE public.club_channel_integrations(club_id uuid,channel text,enabled boolean,target_ref text,updated_at timestamptz DEFAULT now());
CREATE FUNCTION public.marketing_schedule_post(p_post_id uuid,p_scheduled_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
 IF (SELECT body FROM public.marketing_posts WHERE id=p_post_id)='BLOCK' THEN RETURN '{"error":"blocked"}'; END IF;
 UPDATE public.marketing_posts SET status='scheduled',scheduled_at=p_scheduled_at,compliance_status='clean',
 updated_at=clock_timestamp() WHERE id=p_post_id;
 RETURN '{"status":"ok"}';
END $$;
\i supabase/pending-migrations/20270129000057_assistant_campaign_review.sql
CREATE TABLE public.club_marketers(club_id uuid,user_id uuid,PRIMARY KEY(club_id,user_id));
\i supabase/pending-migrations/20270129000059_assistant_campaign_delegation.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; owner_id_a uuid:='91000000-0000-4000-8000-000000000001';
 other_actor uuid:='91000000-0000-4000-8000-000000000002'; post uuid:=gen_random_uuid(); manual uuid:=gen_random_uuid();
 rev uuid; v jsonb; payload jsonb; claimed timestamptz:=clock_timestamp();
BEGIN
 INSERT INTO auth.users(id) VALUES(other_actor);
 INSERT INTO public.club_channel_integrations(club_id,channel,enabled,target_ref) VALUES(a,'telegram',true,'TEST-A');
 INSERT INTO public.marketing_posts(id,club_id,source_kind,body) VALUES(post,a,'auto_event','TEST'),(manual,a,'manual','original');
 PERFORM set_config('request.jwt.claim.sub',owner_id_a::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.marketing_schedule_post(manual,now());
 BEGIN PERFORM public.marketing_schedule_post(post,now()); RAISE EXCEPTION 'direct schedule';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('service_role','public.assistant_campaign_decide(uuid,uuid,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'self approval'; END IF;
 v:=public.assistant_campaign_preview(a,post,NULL); rev:=(v->>'id')::uuid;
 IF v#>>'{snapshot,targets,telegram}' IS DISTINCT FROM 'TEST-A' THEN RAISE EXCEPTION 'target'; END IF;
 PERFORM set_config('request.jwt.claim.sub',other_actor::text,true);
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'wrong owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',owner_id_a::text,true);
 RESET ROLE;
 UPDATE public.marketing_posts SET body='changed' WHERE id=post;
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'stale';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 UPDATE public.club_channel_integrations SET target_ref='TEST-B';
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'new audience';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.club_channel_integrations SET target_ref='TEST-A',updated_at=clock_timestamp();
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'restored target reused approval';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.club_channel_integrations SET target_ref='TEST-B',updated_at=clock_timestamp();
 rev:=(public.assistant_campaign_preview(a,post,now()+interval '1 hour')->>'id')::uuid;
 UPDATE public.assistant_campaign_reviews SET expires_at=now()-interval '1 second' WHERE id=rev;
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'expired decision';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 UPDATE public.marketing_posts SET body='BLOCK' WHERE id=post;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'compliance';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'campaign scheduling refused' THEN RAISE; END IF; END;
 IF EXISTS(SELECT FROM public.assistant_campaign_reviews WHERE approved_at IS NOT NULL) THEN RAISE EXCEPTION 'approval leaked'; END IF;
 UPDATE public.marketing_posts SET body='final' WHERE id=post;
 SET LOCAL ROLE authenticated;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 PERFORM public.assistant_campaign_decide(a,rev,false);
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'reversed decision';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 IF public.assistant_campaign_decide(a,rev,true)->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'approval'; END IF;
 IF public.assistant_campaign_decide(a,rev,true)->>'status' IS DISTINCT FROM 'recorded' THEN RAISE EXCEPTION 'replay'; END IF;
 RESET ROLE;
 BEGIN PERFORM public.marketing_schedule_post(post,now()+interval '1 day'); RAISE EXCEPTION 'changed schedule';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.marketing_posts SET status='processing',claimed_at=claimed WHERE id=post;
 SELECT jsonb_build_object('title',title,'body',body,'media_urls',media_urls,'hashtags',hashtags,'club_id',club_id,'channels',channels)
 INTO payload FROM public.marketing_posts WHERE id=post;
 PERFORM set_config('test.post',post::text,false);
 PERFORM set_config('test.payload',payload::text,false);
 PERFORM set_config('test.claim',claimed::text,false);
END $$;
CREATE TABLE public.post_channel_status(post_id uuid,channel text,status text,sent_at timestamptz,external_message_id text);
\i supabase/pending-migrations/20270129000060_assistant_campaign_attempts.sql
\if :{?private_http}
\i tests/assistant/private-http.pg17.sql
\else
\i tests/assistant/private-recipients.pg17.sql
DO $$
DECLARE post uuid:=current_setting('test.post')::uuid; payload jsonb:=current_setting('test.payload')::jsonb;
 claimed timestamptz:=current_setting('test.claim')::timestamptz;
BEGIN
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload)
 OR public.assistant_campaign_can_send(post,claimed,'telegram','TEST-A',payload)
 OR public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload||'{"body":"edited"}')
 OR public.assistant_campaign_can_send(post,claimed+interval '1 second','telegram','TEST-B',payload)
 THEN RAISE EXCEPTION 'dispatch scope'; END IF;
 RESET ROLE;
 UPDATE public.clubs SET owner_id='91000000-0000-4000-8000-000000000002' WHERE id='92000000-0000-4000-8000-000000000001';
 IF public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload) THEN RAISE EXCEPTION 'transferred'; END IF;
END $$;
SELECT 'PASS campaign direct scheduling guard, actor, content, target, compliance rollback, decision replay and dispatch scope';
\i supabase/pending-migrations/20270129000058_assistant_campaign_history.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 post uuid:=current_setting('test.post')::uuid; other_post uuid:=gen_random_uuid(); v jsonb; cursor_id uuid; r uuid;
BEGIN
 IF has_function_privilege('service_role','public.assistant_campaign_history(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.assistant_campaign_history(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'history grants'; END IF;
 UPDATE public.marketing_posts SET body='later edit' WHERE id=post;
 BEGIN UPDATE public.assistant_campaign_reviews SET snapshot='{}' WHERE approved_at IS NOT NULL;
 RAISE EXCEPTION 'history overwritten'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.assistant_campaign_reviews WHERE rejected_at IS NOT NULL;
 RAISE EXCEPTION 'history deleted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.marketing_posts(id,club_id,source_kind,body) VALUES(other_post,a,'auto_event','more');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.assistant_campaign_history(a);
 RAISE EXCEPTION 'previous owner'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.assistant_campaign_history(b)->'items' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'other club'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 v:=public.assistant_campaign_history(a);
 IF jsonb_array_length(v->'items')<>2 OR v#>>'{items,0,approved}' IS DISTINCT FROM 'true'
 OR v#>>'{items,1,approved}' IS DISTINCT FROM 'false' OR v#>>'{items,0,snapshot,body}' IS DISTINCT FROM 'final'
 OR v#>>'{items,0,snapshot,targets,telegram}' IS DISTINCT FROM 'TEST-B'
 OR (v#>'{items,0,snapshot}') ?| ARRAY['reference','utm','target_versions']
 THEN RAISE EXCEPTION 'history snapshot'; END IF;
 FOR n IN 1..10 LOOP
  r:=(public.assistant_campaign_preview(a,other_post,NULL)->>'id')::uuid;
  PERFORM public.assistant_campaign_decide(a,r,n=10);
 END LOOP;
 v:=public.assistant_campaign_history(a);
 IF jsonb_array_length(v->'items')<>10 OR v->>'more' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'first page'; END IF;
 cursor_id:=(v#>>'{items,9,id}')::uuid;
 v:=public.assistant_campaign_history(a,cursor_id);
 IF v->>'more' IS DISTINCT FROM 'false' OR jsonb_array_length(v->'items')<>2
 OR v#>>'{items,0,post_id}' IS DISTINCT FROM post::text THEN RAISE EXCEPTION 'next page'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.assistant_campaign_history(b,cursor_id);
 RAISE EXCEPTION 'cross club cursor'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SELECT 'PASS immutable campaign history, owner transfer, redaction, scoped pagination and decisions after trigger';
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 owner_a uuid:='91000000-0000-4000-8000-000000000002'; manager uuid:='91000000-0000-4000-8000-000000000003';
 post uuid:=gen_random_uuid(); mine uuid:=gen_random_uuid(); rev uuid; g uuid; v jsonb;
BEGIN
 INSERT INTO auth.users(id) VALUES(manager);
 INSERT INTO public.club_marketers VALUES(a,manager);
 INSERT INTO public.marketing_posts(id,club_id,source_kind,body,created_by) VALUES
 (post,a,'auto_event','TEAM',NULL),(mine,a,'auto_event','SELF',manager);
 IF has_function_privilege('service_role','public.assistant_campaign_delegate(uuid,uuid,boolean,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'service delegation'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 BEGIN PERFORM public.assistant_campaign_preview(a,post,NULL); RAISE EXCEPTION 'implicit marketer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_campaign_delegate(a,manager,true,NULL); RAISE EXCEPTION 'self delegation';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 BEGIN PERFORM public.assistant_campaign_delegate(b,manager,true,NULL); RAISE EXCEPTION 'other club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 v:=public.assistant_campaign_delegate(a,manager,true,NULL);
 g:=(v->>manager::text)::uuid;
 IF g IS NULL THEN RAISE EXCEPTION 'missing grant'; END IF;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 BEGIN PERFORM public.assistant_campaign_preview(a,mine,NULL); RAISE EXCEPTION 'own content';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 PERFORM public.assistant_campaign_delegate(a,manager,false,g);
 PERFORM public.assistant_campaign_delegate(a,manager,true,NULL);
 BEGIN PERFORM public.assistant_campaign_delegate(a,manager,false,g); RAISE EXCEPTION 'stale revoke';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 BEGIN PERFORM public.assistant_campaign_decide(a,rev,true); RAISE EXCEPTION 'reused preview';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 rev:=(public.assistant_campaign_preview(a,post,NULL)->>'id')::uuid;
 PERFORM public.assistant_campaign_decide(a,rev,true);
 RESET ROLE;
 UPDATE public.marketing_posts SET status='processing',claimed_at=now() WHERE id=post;
END $$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; manager uuid:='91000000-0000-4000-8000-000000000003';
 post uuid; payload jsonb; claimed timestamptz;
BEGIN
 SELECT id,claimed_at,jsonb_build_object('title',title,'body',body,'media_urls',media_urls,'hashtags',hashtags,'club_id',club_id,'channels',channels)
 INTO STRICT post,claimed,payload FROM public.marketing_posts WHERE body='TEAM';
 IF NOT public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload) THEN RAISE EXCEPTION 'delegated dispatch'; END IF;
 DELETE FROM public.club_marketers WHERE user_id=manager;
 INSERT INTO public.club_marketers VALUES(a,manager);
 IF public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload) THEN RAISE EXCEPTION 'stale grant'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 PERFORM public.assistant_campaign_delegate(a,manager,true,NULL);
 IF public.assistant_campaign_can_send(post,claimed,'telegram','TEST-B',payload) THEN RAISE EXCEPTION 'revived decision'; END IF;
 UPDATE public.clubs SET owner_id='91000000-0000-4000-8000-000000000001' WHERE id=a;
 IF EXISTS(SELECT FROM public.assistant_campaign_delegations WHERE revoked_at IS NULL) THEN RAISE EXCEPTION 'transfer'; END IF;
END $$;
SELECT 'PASS scoped delegation, no self-approval, stale revoke, membership removal, owner transfer and live dispatch authority';
ALTER TABLE public.post_channel_status ADD COLUMN club_id uuid;
\i supabase/pending-migrations/20270129000061_assistant_campaign_reconciliation.sql
\endif
