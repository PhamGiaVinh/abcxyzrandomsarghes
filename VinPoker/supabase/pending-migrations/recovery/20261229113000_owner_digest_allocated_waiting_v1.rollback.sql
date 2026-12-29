-- Restore the prior reader only when rolling back V04. Keep all published reports.
-- V04 movements belong to the intent. Never add those amounts to legacy receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE
  facts regprocedure := 'private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz)'::regprocedure;
  gen regprocedure := 'private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text)'::regprocedure;
  f text := replace(pg_get_functiondef(facts),chr(13),'');
  g text := replace(pg_get_functiondef(gen),chr(13),'');
  prior text := $old$AND r.total_pay>0 AND (
               SELECT sum(m.applied_amount)
               FROM public.cashier_buyin_movements m
               WHERE m.registration_id=r.id AND m.club_id=p_club_id
                 AND m.tournament_id=r.tournament_id
                 AND m.direction='in' AND m.purpose='buyin'
             )=r.total_pay$old$;
  revised text := $new$AND r.total_pay>0 AND CASE
               WHEN EXISTS (SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
               THEN EXISTS (
                 SELECT 1 FROM private.v04_commits_v1 c
                 JOIN private.v04_intents_v1 i ON i.id=c.intent_id
                 WHERE c.registration_id=r.id AND c.committed_at<=v_as_of
                   AND i.club_id=p_club_id AND i.tournament_id=r.tournament_id
                   AND i.player_id=r.player_id AND c.total_pay=r.total_pay
                   AND private.v04_registration_paid_v1(r.id)=r.total_pay
               )
               ELSE (
                 SELECT sum(m.applied_amount)
                 FROM public.cashier_buyin_movements m
                 WHERE m.registration_id=r.id AND m.club_id=p_club_id
                   AND m.tournament_id=r.tournament_id
                   AND m.direction='in' AND m.purpose='buyin'
               )=r.total_pay
             END$new$;
BEGIN
  IF current_user<>'postgres' OR md5(f)<>'5573db70583628a917bf903df880fb1e'
     OR md5(g)<>'7b0fd442ef21e28d11fd782e8ed3b49f'
     OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))<>'39848a6c5466b391af322869bebeee05'
     OR cardinality(string_to_array(f,revised))<>2
     OR cardinality(string_to_array(g,md5(f)))<>2 THEN
    RAISE EXCEPTION 'owner_digest_allocated_parent_drift';
  END IF;
  g:=replace(g,md5(f),md5(replace(f,revised,prior)));
  f:=replace(f,revised,prior);
  IF md5(f)<>'fafed7bef2b8b5a1b8d7a40a74a0f7d2' OR md5(g)<>'8dd811714afe30576888aa597c6bed31' THEN
    RAISE EXCEPTION 'owner_digest_allocated_patch_drift';
  END IF;
  EXECUTE f;
  EXECUTE g;
  IF replace(pg_get_functiondef(facts),chr(13),'')<>f
     OR replace(pg_get_functiondef(gen),chr(13),'')<>g THEN
    RAISE EXCEPTION 'owner_digest_allocated_result_drift';
  END IF;
END $guard$;
COMMIT;
