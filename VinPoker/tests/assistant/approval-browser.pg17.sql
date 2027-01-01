-- Runs only after the isolated Owner fixture has completed its delivery checks.
BEGIN;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 manager uuid:='91000000-0000-4000-8000-000000000001';
 planner uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid();
 tpl uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); agenda uuid:=gen_random_uuid();
 post uuid:=gen_random_uuid(); direct uuid:=gen_random_uuid(); binding_id uuid; review_id uuid;
 zone_name text; d date; starts timestamptz; payload jsonb; result jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR NOT EXISTS(SELECT FROM public.clubs WHERE id=a AND owner_id=manager AND name='AI TEST A')
 THEN RAISE EXCEPTION 'isolated owner fixture required'; END IF;
 SELECT timezone INTO STRICT zone_name FROM public.club_settings WHERE club_id=a;
 d:=(now() AT TIME ZONE zone_name)::date+3;
 starts:=(d+time '21:00') AT TIME ZONE zone_name;
 INSERT INTO auth.users(id) VALUES(planner),(guest);
 INSERT INTO public.club_dealer_controls(club_id,user_id) VALUES(a,planner);
 INSERT INTO public.assistant_agenda_clubs VALUES(a);
 INSERT INTO public.dealers(id,club_id,user_id,full_name,status) VALUES(worker,a,NULL,'TEST dealer','active');
 INSERT INTO public.dealer_shift_templates(id,club_id,label,scheduled_start_at,scheduled_end_at)
 VALUES(tpl,a,'Night',starts,starts+interval '6 hours');
 -- The review needs both adjacent dates. These shifts never overlap the proposed roster.
 INSERT INTO public.dealer_shift_assignments(club_id,dealer_id,work_date,scheduled_start_at,scheduled_end_at,status)
 VALUES(a,worker,d-1,starts-interval '23 hours',starts-interval '9 hours 59 minutes 59 seconds','published'),
       (a,worker,d+1,starts+interval '14 hours 1 minute',starts+interval '21 hours','confirmed');
 INSERT INTO public.club_channel_integrations(club_id,channel,enabled,target_ref) VALUES(a,'telegram',true,'TEST_A');
 INSERT INTO public.marketing_posts(id,club_id,source_kind,channels,body,created_by)
 VALUES(post,a,'auto_event','["telegram"]','TEST draft',planner),
       (direct,a,'auto_event','["telegram"]','TEST private',planner);
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,guest,987,88,now()) RETURNING id INTO binding_id;
 INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version)
 VALUES(binding_id,1,true,1);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',planner::text,true);
 payload:=jsonb_build_array(jsonb_build_object('dealer_id',worker,'template_id',tpl,'role','Dealer',
   'scheduled_start_at',starts,'scheduled_end_at',starts+interval '6 hours'));
 PERFORM public.assistant_propose_shifts(a,d,'fixture','{}',payload,0,request);
 PERFORM public.assistant_propose_agenda(a,0,agenda,jsonb_build_array(jsonb_build_object('club_id',a,
  'name','TEST event','start_time',to_char(starts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'buy_in',0,'starting_stack',20000,'game_type','nlh')),now()+interval '1 hour');
 PERFORM set_config('request.jwt.claim.sub',manager::text,true);
 -- The Owner browser will review and publish this pending roster.
 PERFORM public.assistant_campaign_preview(a,post,now()+interval '2 hours');
 review_id:=(public.assistant_campaign_preview(a,direct,now()+interval '3 hours')->>'id')::uuid;
 PERFORM public.assistant_campaign_decide(a,review_id,true);
 result:=public.assistant_private_preview(a,review_id,987);
 IF result->>'recipients' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'missing TEST audience'; END IF;
 IF jsonb_array_length(public.assistant_approval_inbox(a)->'items') IS DISTINCT FROM 4
 THEN RAISE EXCEPTION 'missing approval fixtures'; END IF;
END $$;
COMMIT;
