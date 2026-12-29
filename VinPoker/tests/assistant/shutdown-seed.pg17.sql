-- Disposable PostgreSQL only. Both bots use a different ID from the linked account bot.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'vp_fixture'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 THEN RAISE EXCEPTION 'fixture only'; END IF;
 INSERT INTO public.assistant_faq_versions(club_id,article_id,locale,revision,approved_by,approved_at,topic,questions,answer,expires_at)
 VALUES(a,'stop-test','vi',1,'91000000-0000-4000-8000-000000000001',now()-interval '1 hour',
   'policy',ARRAY['Test?'],'Test',now()+interval '1 day');
 UPDATE public.assistant_links SET bot=12 WHERE club_id=a AND chat=81;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_queue_reply(a,'12:1',81,'vi','[{"id":"stop-test","version":1}]',false);
 IF public.assistant_owner_subscribe(a,15,81,true,1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'owner opt-in'; END IF;
END $$;
