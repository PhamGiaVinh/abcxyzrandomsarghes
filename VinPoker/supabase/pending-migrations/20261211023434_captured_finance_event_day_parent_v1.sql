-- Exact LF predecessor for immutable event-day recognition090402.
-- Full finance definition/owner/ACL/overload guard; complete original patch retained.
-- Only proved raw-body LF preimage differs; actual20261211023434, never090402 alias.
-- No registration/ledger/payment/history writes. Recovery retain receipt-based reader,
-- hold consuming UI pending reviewed forward recovery; do not reprice history.
-- Owner decision 2026-10-29: rake/service fee belong to the event day.
-- CLI scaffold20261029090402; pending local candidate, not active ledger.
-- Preserve the existing finance UTC+7 calendar wrapper and exact timestamp
-- interval API. F&B keeps its own sale/refund event recognition unchanged.
-- Rollback: forward restore saved function definition; no data undo needed.
BEGIN;
DO $captured_event_day$ DECLARE captured record;BEGIN
 IF current_user<>'postgres'OR(SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname='get_club_finance_summary')<>1 THEN RAISE EXCEPTION 'captured_event_day_parent_drift' USING ERRCODE='55000';END IF;
 SELECT pg_get_functiondef(oid)AS definition,pg_get_userbyid(proowner)AS owner,proacl::text AS acl INTO captured FROM pg_proc WHERE oid=to_regprocedure('public.get_club_finance_summary(timestamptz,timestamptz,uuid)');
 IF NOT FOUND OR captured.owner<>'postgres'OR captured.acl IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'OR md5(captured.definition)IS DISTINCT FROM 'a90e29499e6c36d8551a0df656358c79' THEN RAISE EXCEPTION 'captured_event_day_parent_drift' USING ERRCODE='55000';END IF;
END $captured_event_day$;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $patch$
DECLARE b record; a record; definition text; patched text;
 old_ym text:=$old$select t.id as tour_id, t.club_id, to_char(t.created_at, 'YYYY-MM') as ym,$old$;
 new_ym text:=$new$select t.id as tour_id, t.club_id, to_char(t.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') as ym,$new$;
 old_filter text:='and t.created_at between p_from and p_to';
 new_filter text:='and t.start_time between p_from and p_to';
 report_anchor text:=E'  with\n  acc_clubs as (';
 event_guard text:=$guard$  -- Event-day recognition cannot invent a date for confirmed registrations.
  if exists (select 1 from public.tournament_registrations tr
    join public.tournaments t on t.id=tr.tournament_id
    where tr.status='confirmed' and t.club_id=any(v_club_ids) and t.start_time is null
      and (coalesce(t.rake_amount,0)<>0 or coalesce(t.service_fee_amount,0)<>0
        or greatest(0,coalesce(tr.total_pay,0)-coalesce(tr.buy_in,0)-coalesce(t.service_fee_amount,0))<>0)) then
    raise exception 'finance_report_event_start_unavailable' using errcode='22023';
  end if;

$guard$;
BEGIN
 SELECT p.*,replace(pg_get_functiondef(p.oid),chr(13),'') AS definition INTO STRICT b
 FROM pg_proc p WHERE oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;
 IF current_user<>'postgres' OR md5(b.prosrc)<>'37a7bdc3acfbd7ad0e5f18d0c748c2bc'
 OR pg_get_userbyid(b.proowner)<>'postgres'
 OR to_regclass('floor_private.finance_event_day_definition_backup_v1') IS NOT NULL THEN
  RAISE EXCEPTION 'finance_event_day_dependency_drift_or_collision';
 END IF;
 definition:=b.definition;
 IF cardinality(string_to_array(definition,old_ym))<>2 OR cardinality(string_to_array(definition,old_filter))<>2
 OR cardinality(string_to_array(definition,report_anchor))<>2 THEN
  RAISE EXCEPTION 'finance_event_day_patch_anchor_drift';
 END IF;
 CREATE TABLE floor_private.finance_event_day_definition_backup_v1(
  signature text PRIMARY KEY,definition text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp());
 REVOKE ALL ON floor_private.finance_event_day_definition_backup_v1 FROM PUBLIC,anon,authenticated,service_role;
 INSERT INTO floor_private.finance_event_day_definition_backup_v1(signature,definition)
 VALUES('public.get_club_finance_summary(timestamptz,timestamptz,uuid)',pg_get_functiondef(b.oid));
 patched:=replace(replace(replace(definition,old_ym,new_ym),old_filter,new_filter),report_anchor,event_guard||report_anchor);
 EXECUTE patched;
 SELECT * INTO STRICT a FROM pg_proc WHERE oid=b.oid;
 IF a.prosrc IS NOT DISTINCT FROM b.prosrc OR a.proacl IS DISTINCT FROM b.proacl OR a.proowner<>b.proowner
 OR a.prosecdef IS DISTINCT FROM b.prosecdef OR a.proconfig IS DISTINCT FROM b.proconfig
 OR a.provolatile IS DISTINCT FROM b.provolatile THEN RAISE EXCEPTION 'finance_event_day_metadata_changed';END IF;
END;
$patch$;
COMMIT;
