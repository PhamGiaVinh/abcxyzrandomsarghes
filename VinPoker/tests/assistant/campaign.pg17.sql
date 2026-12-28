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
\i supabase/migrations/20270129000057_assistant_campaign_review.sql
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
