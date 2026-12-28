\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270129000111_assistant_private_recipients.sql
\i supabase/pending-migrations/20270129000086_assistant_private_schedule.sql
\i supabase/pending-migrations/20270129000126_assistant_private_authorize.sql
\i supabase/pending-migrations/20270129000087_assistant_private_responses.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000010_assistant_staff_replies.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/pending-migrations/20270129000013_assistant_owner_support.sql
\i supabase/pending-migrations/20270129000014_assistant_activity.sql
\i supabase/pending-migrations/20270129000088_assistant_private_campaign_digest.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; v uuid:='91000000-0000-4000-8000-000000000002';
 x uuid:='93000000-0000-4000-8000-000000000001'; y uuid:='93000000-0000-4000-8000-000000000002';
 rev uuid; preview jsonb; guest uuid; link_id uuid;
BEGIN
 SELECT id INTO STRICT rev FROM public.assistant_campaign_reviews
 WHERE post_id=current_setting('test.post')::uuid AND approved_at IS NOT NULL;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
 VALUES(x,a,u,411,81,now()),(y,a,v,411,82,now());
 FOR i IN 3..5 LOOP
   guest:=gen_random_uuid();
   link_id:=('93000000-0000-4000-8000-00000000000'||i)::uuid;
   INSERT INTO auth.users(id) VALUES(guest);
   INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
   VALUES(link_id,a,guest,411,80+i,now());
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',guest::text,true);
   PERFORM public.assistant_marketing_choice(a,link_id,0,true);
   RESET ROLE;
 END LOOP;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 PERFORM public.assistant_marketing_choice(a,y,0,true);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,x,0,true);
 preview:=public.assistant_private_preview(a,rev,411);
 IF preview->>'recipients' IS DISTINCT FROM '5' OR
 public.assistant_private_approve(a,(preview->>'batch')::uuid) IS NOT TRUE THEN
   RAISE EXCEPTION 'private audience or approval';
 END IF;
END $$;
