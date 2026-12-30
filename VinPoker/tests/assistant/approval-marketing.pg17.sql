-- Renew only after the prior channel has changed and the stale items have disappeared.
BEGIN;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 manager uuid:='91000000-0000-4000-8000-000000000001';
 post uuid; planner uuid; direct uuid:=gen_random_uuid(); review_id uuid; result jsonb; batch_id uuid;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR NOT EXISTS(SELECT FROM public.clubs WHERE id=a AND owner_id=manager AND name='AI TEST A')
 OR NOT EXISTS(SELECT FROM public.club_channel_integrations WHERE club_id=a AND target_ref='TEST_B')
 THEN RAISE EXCEPTION 'isolated marketing fixture required'; END IF;
 SELECT id,created_by INTO STRICT post,planner FROM public.marketing_posts
 WHERE club_id=a AND status='draft' AND body='TEST draft';
 INSERT INTO public.marketing_posts(id,club_id,source_kind,channels,body,created_by)
 VALUES(direct,a,'auto_event','["telegram"]','TEST private B',planner);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 PERFORM public.assistant_campaign_preview(a,post,now()+interval '2 hours');
 review_id:=(public.assistant_campaign_preview(a,direct,now()+interval '3 hours')->>'id')::uuid;
 PERFORM public.assistant_campaign_decide(a,review_id,true);
 batch_id:=(public.assistant_private_preview(a,review_id,987)->>'batch')::uuid;
 result:=public.assistant_marketing_review_detail(a,'private',batch_id,NULL);
 IF result#>>'{content,eligible}' IS DISTINCT FROM '1' OR result->>'status'<>'pending'
 OR result::text LIKE '%binding%' OR result::text LIKE '%chat%' THEN RAISE EXCEPTION 'private preview'; END IF;
 BEGIN
   PERFORM public.assistant_marketing_review_detail(a,'campaign',post,review_id);
   RAISE EXCEPTION 'wrong review';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 BEGIN
   PERFORM public.assistant_marketing_review_detail(a,'private',batch_id,NULL);
   RAISE EXCEPTION 'planner read private batch';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 BEGIN
   INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version)
   SELECT x.binding,x.revision+1,false,1 FROM public.assistant_private_recipients x WHERE x.batch=batch_id;
   result:=public.assistant_marketing_review_detail(a,'private',batch_id,NULL);
   IF result#>>'{content,eligible}' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'withdrawal missing'; END IF;
   RAISE SQLSTATE 'Z0001';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL; END;
 IF has_function_privilege('anon','public.assistant_marketing_review_detail(uuid,text,uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.assistant_marketing_review_detail(uuid,text,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'unexpected marketing detail grant'; END IF;
END $$;
COMMIT;
