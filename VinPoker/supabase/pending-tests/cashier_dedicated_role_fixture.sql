-- Isolated HTTP fixture only. setup=0 verifies the same actors after browser use.
BEGIN;
SELECT set_config('vinpoker.test_role_actors', :'actors', true),
       set_config('vinpoker.test_role_setup', :'setup', true) \g /dev/null
DO $$
DECLARE actor record; actors jsonb:=current_setting('vinpoker.test_role_actors')::jsonb;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001' AND name='Cashier Edge TEST')
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='ad200000-0000-4000-8000-000000000002' AND name='Other tenant check-in TEST')
 OR jsonb_array_length(actors)<>4
 OR (SELECT count(DISTINCT a->>'userId') FROM jsonb_array_elements(actors) a)<>4
 OR (SELECT array_agg(a->>'role' ORDER BY a->>'role') FROM jsonb_array_elements(actors) a)
    IS DISTINCT FROM ARRAY['cashier','floor','foreign_tracker','tracker']::text[]
 THEN RAISE EXCEPTION 'dedicated_roles_owned_fixture_required'; END IF;
 FOR actor IN SELECT * FROM jsonb_to_recordset(actors) AS a(role text,"userId" uuid,"clubId" uuid,grantor uuid) LOOP
  IF actor."clubId" IS DISTINCT FROM (CASE WHEN actor.role='foreign_tracker'
    THEN 'ad200000-0000-4000-8000-000000000002'::uuid ELSE 'a2000000-0000-4000-8000-000000000001'::uuid END)
  OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=actor."userId" AND u.email='cashier-dedicated-'||actor.role||'@test.invalid')
  OR NOT EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=actor."clubId" AND c.owner_id=actor.grantor)
  THEN RAISE EXCEPTION 'dedicated_role_identity_or_club_mismatch'; END IF;
  IF current_setting('vinpoker.test_role_setup')='1' THEN
   IF to_regclass('ops_load_fixture_v1.schema_fence') IS NOT NULL
   OR EXISTS(SELECT 1 FROM public.tournament_registrations WHERE tournament_id='a3000000-0000-4000-8000-000000000001')
   THEN RAISE EXCEPTION 'dedicated_role_setup_requires_pre_admission'; END IF;
   INSERT INTO public.profiles(user_id,display_name) VALUES(actor."userId",'Dedicated role TEST '||actor.role);
   IF actor.role='floor' THEN
    INSERT INTO public.club_floors(club_id,user_id,granted_by) VALUES(actor."clubId",actor."userId",actor.grantor);
   ELSIF actor.role='cashier' THEN
    INSERT INTO public.club_cashiers(club_id,user_id,granted_by) VALUES(actor."clubId",actor."userId",actor.grantor);
   ELSE
    INSERT INTO public.club_trackers(club_id,user_id,granted_by) VALUES(actor."clubId",actor."userId",actor.grantor);
   END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM public.clubs WHERE owner_id=actor."userId")
  OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor."userId" AND role::text<>'player')
  OR (SELECT count(*) FROM public.club_cashiers WHERE user_id=actor."userId")<>(CASE WHEN actor.role='cashier' THEN 1 ELSE 0 END)
  OR public.is_club_cashier(actor."userId",actor."clubId") IS DISTINCT FROM (actor.role='cashier')
  OR EXISTS(SELECT 1 FROM public.club_dealer_controls WHERE user_id=actor."userId")
  OR EXISTS(SELECT 1 FROM public.dealers WHERE user_id=actor."userId")
  OR (SELECT count(*) FROM public.club_floors WHERE user_id=actor."userId")<>(CASE WHEN actor.role='floor' THEN 1 ELSE 0 END)
  OR (SELECT count(*) FROM public.club_trackers WHERE user_id=actor."userId")<>(CASE WHEN actor.role IN ('tracker','foreign_tracker') THEN 1 ELSE 0 END)
  OR public.is_club_floor(actor."userId",actor."clubId") IS DISTINCT FROM (actor.role='floor')
  OR public.is_club_tracker(actor."userId",actor."clubId") IS DISTINCT FROM (actor.role IN ('tracker','foreign_tracker'))
  THEN RAISE EXCEPTION 'dedicated_role_exclusivity_failed'; END IF;
 END LOOP;
END $$;
SELECT jsonb_build_object('kind','ISOLATED_DEDICATED_ROLE_GRANT_CHECK','actors',
 (SELECT jsonb_agg(a-'grantor') FROM jsonb_array_elements(current_setting('vinpoker.test_role_actors')::jsonb) a),
 'exclusive',true,'setup',current_setting('vinpoker.test_role_setup')='1','productionChanged',false);
COMMIT;
