-- Rollback-only regression. Supply psql variables from an owned TEST fixture:
-- club_id, other_club_id, intent_id, member_id, actor_a, actor_b,
-- customer_actor, foreign_actor, legacy_request_id.
-- Never run against production. No registration/payment constructor is called.
\set ON_ERROR_STOP on
BEGIN;
DO $owned$ BEGIN
 IF (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database())
  IS DISTINCT FROM 'vinpoker-owned-v03-reghandoff-20261209'
 THEN RAISE EXCEPTION 'owned_registration_handoff_fixture_required';END IF;
END $owned$;
SELECT set_config('vp.regtest.club',:'club_id',true),set_config('vp.regtest.other',:'other_club_id',true),
 set_config('vp.regtest.intent',:'intent_id',true),set_config('vp.regtest.member',:'member_id',true),
 set_config('vp.regtest.actor_a',:'actor_a',true),set_config('vp.regtest.actor_b',:'actor_b',true),
 set_config('vp.regtest.customer',:'customer_actor',true),set_config('vp.regtest.foreign',:'foreign_actor',true),
 set_config('vp.regtest.legacy_request',:'legacy_request_id',true);
CREATE TEMP TABLE regtest_results(name text NOT NULL);
CREATE FUNCTION pg_temp.regtest_check(value boolean,label text)RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'regtest_failed: %',label;END IF;
 INSERT INTO pg_temp.regtest_results VALUES(label);
END $$;
CREATE FUNCTION pg_temp.regtest_actor(actor uuid)RETURNS void LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
 SELECT id INTO sid FROM auth.sessions WHERE user_id=actor ORDER BY created_at DESC LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'regtest_existing_session_required';END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated',
  'session_id',sid,'exp',extract(epoch FROM clock_timestamp())+600)::text,true);
END $$;
CREATE FUNCTION pg_temp.regtest_money(subject uuid)RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('intent',to_jsonb(i),'quota',t.free_rake_used,
  'movements',(SELECT jsonb_agg(to_jsonb(m)ORDER BY m.id)FROM public.cashier_buyin_movements m WHERE m.v04_intent_id=i.id),
  'allocations',(SELECT jsonb_agg(to_jsonb(a)ORDER BY to_jsonb(a)::text)FROM private.v04_allocations_v1 a WHERE a.intent_id=i.id),
  'commits',(SELECT jsonb_agg(to_jsonb(c)ORDER BY c.intent_id)FROM private.v04_commits_v1 c WHERE c.intent_id=i.id),
  'registrations',(SELECT jsonb_agg(to_jsonb(r)ORDER BY r.id)FROM public.tournament_registrations r WHERE r.player_id=i.player_id AND r.tournament_id=i.tournament_id),
  'entries',(SELECT count(*)FROM public.tournament_entries e WHERE e.tournament_id=i.tournament_id))
 FROM private.v04_intents_v1 i JOIN public.tournaments t ON t.id=i.tournament_id WHERE i.id=subject
$$;
DO $regression$
DECLARE club uuid:=current_setting('vp.regtest.club')::uuid;other_club uuid:=current_setting('vp.regtest.other')::uuid;
 subject uuid:=current_setting('vp.regtest.intent')::uuid;member uuid:=current_setting('vp.regtest.member')::uuid;
 a uuid:=current_setting('vp.regtest.actor_a')::uuid;b uuid:=current_setting('vp.regtest.actor_b')::uuid;
 request uuid:=gen_random_uuid();claim_request uuid:=gen_random_uuid();old_request uuid:=current_setting('vp.regtest.legacy_request')::uuid;
 created jsonb;claimed jsonb;finished jsonb;first_page jsonb;last_page jsonb;old_receipt jsonb;value jsonb;
 money_before jsonb:=pg_temp.regtest_money(subject);i integer;
 existing_work bigint:=(SELECT count(*)FROM public.member_handoff_tasks WHERE club_id=club AND buyin_intent_id=subject);
BEGIN
 IF existing_work>=99 THEN RAISE EXCEPTION 'regtest_subject_needs_fewer_than_99_existing_tasks';END IF;
 PERFORM pg_temp.regtest_actor(a);
 created:=public.create_registration_handoff_v1(club,subject,request,'TEST subject regression','urgent','TEST later shift');
 PERFORM pg_temp.regtest_check(created->>'club_id'=club::text AND created->>'buyin_intent_id'=subject::text
  AND created->'member_id'='null'::jsonb AND created->>'created_by'=a::text,'server assigns exact intent subject without member');
 PERFORM pg_temp.regtest_check(public.create_registration_handoff_v1(club,subject,request,'TEST subject regression','urgent','TEST later shift')=created,'same create request returns original receipt');
 BEGIN
  PERFORM public.create_registration_handoff_v1(club,subject,request,'TEST changed note','urgent','TEST later shift');
  RAISE EXCEPTION 'missing request conflict';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN PERFORM pg_temp.regtest_check(true,'changed same-key payload is rejected');END;
 PERFORM pg_temp.regtest_check(public.get_registration_handoff_request_v1(club,subject,request)=created,'originating actor recovers exact receipt');
 PERFORM pg_temp.regtest_check(public.get_member_handoff_request_v1(club,member,request)IS NULL,'member recovery cannot read registration work');
 old_receipt:=public.get_member_handoff_request_v1(club,member,old_request);
 PERFORM pg_temp.regtest_check(old_receipt IS NOT NULL AND NOT(old_receipt?'buyin_intent_id'),'pre-extension member receipt stays unchanged');
 PERFORM pg_temp.regtest_check(public.get_registration_handoff_request_v1(club,subject,old_request)IS NULL,'registration recovery cannot read old member work');
 BEGIN
  PERFORM public.create_registration_handoff_v1(club,subject,old_request,'TEST old member key','normal','TEST shift');
  RAISE EXCEPTION 'missing shared-key conflict';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN PERFORM pg_temp.regtest_check(true,'member and registration share global actor request fence');END;
 PERFORM pg_temp.regtest_actor(b);
 PERFORM pg_temp.regtest_check(public.get_registration_handoff_request_v1(club,subject,request)IS NULL,'another staff actor cannot recover private request');
 claimed:=public.transition_registration_handoff_v1(club,subject,(created->>'id')::uuid,claim_request,1,'claim');
 PERFORM pg_temp.regtest_check(claimed->>'assigned_to'=b::text AND claimed->>'revision'='2','claim assigns current actor and next revision');
 PERFORM pg_temp.regtest_actor(a);
 BEGIN
  PERFORM public.transition_registration_handoff_v1(club,subject,(created->>'id')::uuid,gen_random_uuid(),2,'complete');
  RAISE EXCEPTION 'missing assignee check';
 EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.regtest_check(true,'non-assignee cannot complete');END;
 BEGIN
  PERFORM public.transition_registration_handoff_v1(club,subject,(created->>'id')::uuid,gen_random_uuid(),1,'claim');
  RAISE EXCEPTION 'missing stale revision check';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN PERFORM pg_temp.regtest_check(true,'stale competing claim is rejected');END;
 PERFORM pg_temp.regtest_actor(b);
 finished:=public.transition_registration_handoff_v1(club,subject,(created->>'id')::uuid,gen_random_uuid(),2,'complete');
 PERFORM pg_temp.regtest_check(finished->>'status'='done' AND finished->>'revision'='3','assignee completes exactly next revision');
 PERFORM pg_temp.regtest_check(public.transition_registration_handoff_v1(club,subject,(created->>'id')::uuid,claim_request,1,'claim')=claimed,'replayed claim returns immutable earlier receipt');
 PERFORM pg_temp.regtest_check((SELECT count(*)=3 FROM public.member_handoff_events WHERE task_id=(created->>'id')::uuid),'one event per effective transition');
 PERFORM pg_temp.regtest_actor(a);
 BEGIN
  PERFORM public.list_registration_handoffs_v1(other_club,subject);
  RAISE EXCEPTION 'missing other club denial';
 EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.regtest_check(true,'club switch cannot reuse subject');END;
 BEGIN
  PERFORM public.list_registration_handoffs_v1(club,gen_random_uuid());
  RAISE EXCEPTION 'missing unknown intent denial';
 EXCEPTION WHEN SQLSTATE 'PT404' THEN PERFORM pg_temp.regtest_check(true,'unknown intent cannot acquire handoff identity');END;
 BEGIN
  PERFORM public.create_registration_handoff_v1(club,subject,gen_random_uuid(),' ','normal','TEST shift');
  RAISE EXCEPTION 'missing empty note check';
 EXCEPTION WHEN invalid_parameter_value THEN PERFORM pg_temp.regtest_check(true,'empty note is rejected');END;
 PERFORM pg_temp.regtest_actor(current_setting('vp.regtest.customer')::uuid);
 BEGIN
  PERFORM public.list_registration_handoffs_v1(club,subject);
  RAISE EXCEPTION 'missing customer denial';
 EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.regtest_check(true,'customer cannot read staff handoff');END;
 PERFORM pg_temp.regtest_actor(current_setting('vp.regtest.foreign')::uuid);
 BEGIN
  PERFORM public.list_registration_handoffs_v1(club,subject);
  RAISE EXCEPTION 'missing foreign actor denial';
 EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.regtest_check(true,'foreign owner cannot read club work');END;
 PERFORM pg_temp.regtest_actor(a);
 BEGIN
  PERFORM public.list_registration_handoffs_v1(club,subject,jsonb_build_object('club_id',club,'buyin_intent_id',gen_random_uuid(),'version',repeat('a',32),'offset',100));
  RAISE EXCEPTION 'missing cursor identity check';
 EXCEPTION WHEN invalid_parameter_value THEN PERFORM pg_temp.regtest_check(true,'cursor cannot cross intent identity');END;
 FOR i IN 1..100 LOOP
  PERFORM public.create_registration_handoff_v1(club,subject,gen_random_uuid(),'TEST pagination '||i,'normal','TEST page shift');
 END LOOP;
 first_page:=public.list_registration_handoffs_v1(club,subject);
 last_page:=public.list_registration_handoffs_v1(club,subject,first_page->'next_cursor');
 PERFORM pg_temp.regtest_check(jsonb_array_length(first_page->'tasks')=100 AND(first_page->>'has_more')::boolean,'first page is bounded with continuation');
 PERFORM pg_temp.regtest_check(jsonb_array_length(last_page->'tasks')=existing_work+1 AND NOT(last_page->>'has_more')::boolean AND last_page->'next_cursor'='null'::jsonb,'final page has remaining work and no phantom continuation');
 PERFORM pg_temp.regtest_check(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(first_page->'tasks')x JOIN jsonb_array_elements(last_page->'tasks')y ON x->>'id'=y->>'id'),'pages do not duplicate tasks');
 PERFORM public.create_registration_handoff_v1(club,subject,gen_random_uuid(),'TEST invalidates page version','normal','TEST page shift');
 BEGIN
  PERFORM public.list_registration_handoffs_v1(club,subject,first_page->'next_cursor');
  RAISE EXCEPTION 'missing stale page check';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN PERFORM pg_temp.regtest_check(true,'changed work invalidates old cursor');END;
 value:=public.transition_member_handoff_v1(club,member,(old_receipt->>'id')::uuid,gen_random_uuid(),1,'claim');
 value:=public.transition_member_handoff_v1(club,member,(old_receipt->>'id')::uuid,gen_random_uuid(),2,'complete');
 PERFORM pg_temp.regtest_check(value->>'status'='done' AND value->'buyin_intent_id'='null'::jsonb,'original member transition still works after schema extension');
 value:=public.create_member_handoff_v1(club,member,gen_random_uuid(),'TEST old writer still isolated','normal','TEST member shift');
 PERFORM pg_temp.regtest_check(value->>'member_id'=member::text AND value->'buyin_intent_id'='null'::jsonb,'original member create remains isolated');
 BEGIN
  INSERT INTO public.member_handoff_tasks(club_id,member_id,buyin_intent_id,created_by,note,priority,target_shift)
  VALUES(club,member,subject,a,'TEST invalid mixed subject','normal','TEST');
  RAISE EXCEPTION 'missing xor subject check';
 EXCEPTION WHEN check_violation THEN PERFORM pg_temp.regtest_check(true,'database rejects mixed member and registration subject');END;
 PERFORM pg_temp.regtest_check(pg_temp.regtest_money(subject)=money_before,'all payment commit quota registration and entry facts stay unchanged');
 PERFORM pg_temp.regtest_check(NOT EXISTS(SELECT 1 FROM public.club_members m JOIN private.v04_intents_v1 i ON i.id=subject WHERE m.club_id=club AND m.player_user_id=i.player_id),'handoff creates no membership entitlement');
END $regression$;
SELECT jsonb_build_object('status','SCOPED_NATIVE_REGISTRATION_HANDOFF_REGRESSION_PASS',
 'checks',(SELECT count(*)FROM pg_temp.regtest_results),'results',(SELECT jsonb_agg(name ORDER BY name)FROM pg_temp.regtest_results));
ROLLBACK;
