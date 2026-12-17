-- Rollback for unpromoted TEST candidate. Preserve the existing attendance and entry rules.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE
  facts regprocedure := 'private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz)'::regprocedure;
  gen regprocedure := 'private.generate_owner_daily_digest_core_v3(uuid,date,uuid,text)'::regprocedure;
  f text := replace(pg_get_functiondef(facts),chr(13),'');
  g text := replace(pg_get_functiondef(gen),chr(13),'');
  prior text := $old$WHERE r.status='confirmed'
  ), reg_quality AS ($old$;
  revised text := $new$WHERE r.status='confirmed'
         OR (r.status='pending' AND r.club_id=p_club_id
             AND r.cashier_paid_at IS NOT NULL AND r.cashier_paid_at<=v_as_of
             AND r.total_pay>0 AND (
               SELECT sum(m.applied_amount)
               FROM public.cashier_buyin_movements m
               WHERE m.registration_id=r.id AND m.club_id=p_club_id
                 AND m.tournament_id=r.tournament_id
                 AND m.direction='in' AND m.purpose='buyin'
             )=r.total_pay
             AND NOT EXISTS (
               SELECT 1 FROM public.cashier_buyin_movements reversal
               WHERE reversal.registration_id=r.id AND reversal.direction='out'
             ))
  ), reg_quality AS ($new$;
  old_join text := 'JOIN registrations r ON r.id=e.registration_id';
  new_join text := old_join || ' AND r.status=''confirmed''';
BEGIN
  IF current_user<>'postgres' OR md5(f)<>'fafed7bef2b8b5a1b8d7a40a74a0f7d2'
     OR md5(g)<>'8dd811714afe30576888aa597c6bed31'
     OR strpos(f,revised)=0 OR strpos(f,new_join)=0 THEN
    RAISE EXCEPTION 'digest_paid_parent_drift';
  END IF;
  f:=replace(replace(f,revised,prior),new_join,old_join);
  g:=replace(g,'fafed7bef2b8b5a1b8d7a40a74a0f7d2',md5(f));
  EXECUTE f;
  EXECUTE g;
  IF md5(replace(pg_get_functiondef(facts),chr(13),''))<>'0b888752c71e54fb6e97f0e5497f6b94'
     OR md5(replace(pg_get_functiondef(gen),chr(13),''))<>'3b601e4629362f6585eef103f6e560ca' THEN
    RAISE EXCEPTION 'digest_paid_result_drift';
  END IF;
END $guard$;
COMMIT;
