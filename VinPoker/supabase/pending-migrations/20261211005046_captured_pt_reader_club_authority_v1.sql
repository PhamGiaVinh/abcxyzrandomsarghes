-- Exact LF capture path for immutable364. Only accepted reader predecessor hashes differ.
-- Fresh whole-definition/owner/ACL pin; original helper guards and complete installer preserved.
-- Original cap/reservation +319 sum parents required; no wage math/history changes.
-- Record actual20261211005046, never original364; original CRLF path remains separate.
-- Recovery rollback before commit or reviewed forward containment preserving scoped reads;
-- never restore ambient global-role access or alter financial history.
-- E05 PT reader only: canonical club financial read; no math/write changes.
-- Pending, owner-gated; created with Supabase migration new. No production apply.
-- ROLLBACK: retain restrictive reader while reverting UI. Restoring the old
-- ambient club_admin gate reopens a confirmed cross-club read. On incompatibility,
-- disable only PT operator read until an owner-approved repair; preserve receipts.
BEGIN;
SET LOCAL search_path=public,pg_temp;
DO $captured_reader$ BEGIN
 IF current_user<>'postgres'OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE oid='public.get_club_pt_wages(uuid)'::regprocedure AND p.proowner::regrole::text='postgres'AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'AND md5(pg_get_functiondef(p.oid))='db71b8461e511dd694aa6f75e8ee9e77')THEN
 RAISE EXCEPTION 'captured_pt_reader_parent_drift' USING ERRCODE='55000';END IF;
END $captured_reader$;
DO $admission$
DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.proname='get_club_pt_wages')<>1 THEN
  RAISE EXCEPTION 'pt_reader_overload_drift'; END IF;
 FOR r IN SELECT * FROM (VALUES
  ('public.get_club_pt_wages(uuid)',ARRAY['22c78fde748663dc5566480b520e04d4','891c5bf50e92d8f30ebb4716489ef1bd'],ARRAY['db71b8461e511dd694aa6f75e8ee9e77','232ecb4469f0cd8ed01d8de31f096ddf'],'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public._pt_wage_balance(uuid)',ARRAY['780876fa1e6e44b512d27f2d63e9f711'],ARRAY['5beccf8ee0255d65c4f23cea36e02fbd'],'{postgres=X/postgres,service_role=X/postgres}'),
  ('public.has_role(uuid,public.app_role)',ARRAY['dae5cfc5a8d92461a428f6702e4e65af'],ARRAY['187a79a40c4f51499677e49b6aa4e456'],'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres,anon=X/postgres}')
 )v(signature,body_hashes,definition_hashes,acl) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(r.signature)
    AND md5(p.prosrc)=ANY(r.body_hashes) AND md5(pg_get_functiondef(p.oid))=ANY(r.definition_hashes)
    AND p.proacl::text=r.acl AND pg_get_userbyid(p.proowner)='postgres') THEN
   RAISE EXCEPTION 'pt_reader_dependency_drift: %',r.signature; END IF;
 END LOOP;
END;
$admission$;
-- Normalize only source line endings so LF/CRLF checkouts install the same body.
DO $install$ BEGIN
 EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.get_club_pt_wages(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid                     uuid := auth.uid();
  v_rows                    jsonb := '[]'::jsonb;
  v_standby_accrual_enabled boolean := false;
  v_effective_from          timestamptz;
  r record;
  v_bal jsonb;
begin
  if v_uid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not (
    public.has_role(v_uid, 'super_admin'::app_role)
    or exists (select 1 from public.clubs c where c.id = p_club_id and c.owner_id = v_uid)
    or exists (select 1 from public.club_cashiers cc where cc.club_id = p_club_id and cc.user_id = v_uid)
    or exists (select 1 from public.club_accountants ca where ca.club_id = p_club_id and ca.user_id = v_uid)
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select p.standby_accrual_enabled, p.effective_from
    into v_standby_accrual_enabled, v_effective_from
  from public.dealer_pt_wage_accrual_policies p
  where p.club_id = p_club_id;

  v_standby_accrual_enabled := coalesce(v_standby_accrual_enabled, false);
  if not v_standby_accrual_enabled then
    v_effective_from := null;
  end if;

  for r in
    select d.id
    from public.dealers d
    where d.club_id = p_club_id
      and d.status = 'active'
      and d.employment_type = 'part_time'
      and d.deleted_at is null
    order by d.full_name
  loop
    v_bal := public._pt_wage_balance(r.id);
    v_bal := v_bal || jsonb_build_object(
      'last_payment', (
        select jsonb_build_object('amount_vnd', w.amount_vnd, 'paid_at', w.paid_at)
        from public.dealer_pt_wage_payments w
        where w.dealer_id = r.id and w.voided_at is null
        order by w.paid_at desc
        limit 1
      )
    );
    v_rows := v_rows || jsonb_build_array(v_bal);
  end loop;

  return jsonb_build_object(
    'club_id', p_club_id,
    'as_of', now(),
    'accrual_mode', case when v_standby_accrual_enabled then 'continuous_standby' else 'capped_24h' end,
    'standby_accrual_enabled', v_standby_accrual_enabled,
    'policy_effective_from', v_effective_from,
    'dealers', v_rows
  );
end;
$function$$ddl$, E'\r\n', E'\n');
END; $install$;
COMMIT;
