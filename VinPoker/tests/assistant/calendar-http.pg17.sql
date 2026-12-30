\i supabase/pending-migrations/20270129000115_assistant_ops_calendar.sql
DO $$
DECLARE c uuid; event uuid; lang text; code text; zone text; stamp timestamptz; actor uuid:='91000000-0000-4000-8000-000000000001';
BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 FOREACH code IN ARRAY ARRAY['A','B','C','D','Other'] LOOP
   c:=CASE WHEN code='Other' THEN '92000000-0000-4000-8000-000000000002'::uuid ELSE '92000000-0000-4000-8000-000000000001'::uuid END;
   SELECT timezone INTO STRICT zone FROM public.club_settings WHERE club_id=c;
   stamp:=((now() AT TIME ZONE zone)::date + CASE code
     WHEN 'B' THEN interval '24 hours' WHEN 'C' THEN interval '23 hours 50 minutes'
     WHEN 'D' THEN interval '1 hour' ELSE interval '23 hours 59 minutes' END) AT TIME ZONE zone;
   event:=gen_random_uuid();
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
   VALUES(event,c,'matrix-'||code,stamp,100,'scheduled');
   FOREACH lang IN ARRAY ARRAY['vi','en','zh-CN','ko','ja','th'] LOOP
     IF code='D' THEN
       -- Historical fixture approved before this morning's start.
       INSERT INTO public.assistant_faq_versions
       (club_id,article_id,locale,revision,approved_by,approved_at,topic,questions,answer,expires_at,tournament_id,starts_at)
       VALUES(c,'matrix-D',lang,1,actor,stamp-interval '1 day','schedule',ARRAY['Start D'],'Flight D · {{club_start}}',now()+interval '3 days',event,stamp);
     ELSE
       SET LOCAL ROLE authenticated;
       PERFORM public.assistant_publish_faq(c,'matrix-'||code,lang,0,'schedule',ARRAY['Start '||code],
         'Flight '||code||' · {{club_start}}',now()+interval '3 days',event,stamp);
       IF code='A' THEN
         PERFORM public.assistant_publish_faq(c,'matrix-price',lang,0,'schedule',ARRAY['Fee A'],'PRICE',now()+interval '3 days',event,stamp);
       END IF;
       RESET ROLE;
     END IF;
   END LOOP;
 END LOOP;
 UPDATE public.tournaments SET status='cancelled' WHERE name='matrix-C';
END $$;
