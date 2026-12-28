\i supabase/migrations/20270129000011_assistant_identity.sql
\i supabase/migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/migrations/20270129000111_assistant_private_recipients.sql
\i supabase/migrations/20270129000086_assistant_private_schedule.sql
\i supabase/migrations/20270129000126_assistant_private_authorize.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; v uuid:='91000000-0000-4000-8000-000000000002';
 x uuid:='93000000-0000-4000-8000-000000000001'; y uuid:='93000000-0000-4000-8000-000000000002';
 rev uuid; preview jsonb;
BEGIN
 SELECT id INTO STRICT rev FROM public.assistant_campaign_reviews
 WHERE post_id=current_setting('test.post')::uuid AND approved_at IS NOT NULL;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
 VALUES(x,a,u,411,81,now()),(y,a,v,411,82,now());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 PERFORM public.assistant_marketing_choice(a,y,0,true);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,x,0,true);
 preview:=public.assistant_private_preview(a,rev,411);
 IF preview->>'recipients' IS DISTINCT FROM '2' OR
 public.assistant_private_approve(a,(preview->>'batch')::uuid) IS NOT TRUE THEN
   RAISE EXCEPTION 'private audience or approval';
 END IF;
END $$;
