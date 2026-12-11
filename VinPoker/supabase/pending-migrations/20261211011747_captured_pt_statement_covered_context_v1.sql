-- Exact captured LF actor-catalog path for immutable366; original CRLF path stays separate.
-- Fresh whole actor/reader definitions/owners/ACLs pinned; original admission/installer retained.
-- Only actor predecessor body/definition fingerprints differ, not authorization or coverage logic.
-- Record actual20261211011747, never old366; no statements/intents/payments/history rewritten.
-- Recovery rollback before commit or keep restrictive additive reader with prior UI;
-- never clear durable pending intents or bypass unverified coverage.
-- E05 payment confirmation: read covered interval from the linked PT settlement.
-- Additive read-only metadata; no statement, amount, payment or history mutation.
-- Pending, owner-gated. Apply/verify this reader before deploying its UI.
-- ROLLBACK: keep additive reader with old UI. New UI blocks unverified coverage;
-- preserve all durable intents and payment receipts; never clear pending intents.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
DO $captured_context$ DECLARE r record;p record;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_pt_context_parent_drift' USING ERRCODE='55000';END IF;
 FOR r IN SELECT*FROM(VALUES
 ('public._assert_dealer_payroll_statement_actor(uuid)','149f00f08b378fbfb9ed3a576e01bae6','{postgres=X/postgres,service_role=X/postgres}'),
 ('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)','c514e8541d391590617736b17924d195','{postgres=X/postgres,authenticated=X/postgres}')
 )AS expected(signature,full_md5,acl)LOOP
 SELECT pg_get_functiondef(f.oid)AS definition,f.proowner::regrole::text AS owner,f.proacl::text AS acl INTO p FROM pg_proc f WHERE oid=to_regprocedure(r.signature);
 IF NOT FOUND OR p.owner<>'postgres'OR p.acl IS DISTINCT FROM r.acl OR md5(p.definition)IS DISTINCT FROM r.full_md5 THEN RAISE EXCEPTION 'captured_pt_context_parent_drift' USING ERRCODE='55000';END IF;
 END LOOP;
END $captured_context$;
DO $admission$ DECLARE r record; BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='get_part_time_payroll_statement_status_v1')<>1 THEN RAISE EXCEPTION 'pt_context_overload_drift';END IF;
 FOR r IN SELECT * FROM (VALUES ('public._assert_dealer_payroll_statement_actor(uuid)',ARRAY['f9d4ed9fc8c5ee5b8e0f07b92711c9ca'],ARRAY['149f00f08b378fbfb9ed3a576e01bae6'],'{postgres=X/postgres,service_role=X/postgres}','postgres'),
 ('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)',ARRAY['c60a3e9eb07c88ced3b0c1c5f5fc5fbe','ed1d9fec9f9d98db3cca6f59a228ba04'],ARRAY['c514e8541d391590617736b17924d195','a35d62fe59067893dcae90e32449c837'],'{postgres=X/postgres,authenticated=X/postgres}','postgres'))v(signature,body_hashes,definition_hashes,acl,owner_name) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(r.signature) AND md5(p.prosrc)=ANY(r.body_hashes) AND md5(pg_get_functiondef(p.oid))=ANY(r.definition_hashes) AND p.proacl::text=r.acl AND pg_get_userbyid(p.proowner)=r.owner_name) THEN RAISE EXCEPTION 'pt_context_dependency_drift: %',r.signature; END IF;
 END LOOP;
END;$admission$;
DO $install$ BEGIN EXECUTE replace($ddl$CREATE OR REPLACE FUNCTION public.get_part_time_payroll_statement_status_v1(p_club_id uuid, p_dealer_id uuid, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE s public.dealer_payroll_statements%ROWTYPE; coverage public.dealer_pt_wage_settlements%ROWTYPE;
BEGIN
 IF p_club_id IS NULL OR p_dealer_id IS NULL THEN
 RAISE EXCEPTION 'PAYROLL_STATEMENT_INVALID_REQUEST' USING ERRCODE='22023';END IF;
 PERFORM public._assert_dealer_payroll_statement_actor(p_club_id);
 IF NOT EXISTS(SELECT 1 FROM public.dealers d WHERE d.id=p_dealer_id AND d.club_id=p_club_id) THEN
 RAISE EXCEPTION 'PAYROLL_STATEMENT_DEALER_NOT_FOUND' USING ERRCODE='P0002';END IF;
 SELECT * INTO s FROM public.dealer_payroll_statements x
 WHERE x.club_id=p_club_id AND x.dealer_id=p_dealer_id AND x.statement_kind='part_time_settlement'
 AND ((p_request_id IS NOT NULL AND x.request_id=p_request_id)
 OR (p_request_id IS NULL AND x.state NOT IN('voided','replaced')))
 ORDER BY x.finalized_at DESC,x.id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT x.* INTO STRICT coverage FROM public.dealer_pt_wage_settlements x
 WHERE x.statement_id=s.id AND x.club_id=s.club_id AND x.dealer_id=s.dealer_id;
 IF coverage.amount_vnd IS DISTINCT FROM s.net_amount_vnd
  OR coverage.covered_from IS NULL OR coverage.covered_to IS NULL
  OR coverage.covered_to<coverage.covered_from THEN
  RAISE EXCEPTION 'PT_STATEMENT_COVERAGE_UNVERIFIED' USING ERRCODE='55000'; END IF;
 RETURN pg_catalog.jsonb_build_object('statement_id',s.id,'request_id',s.request_id,
 'club_id',s.club_id,'dealer_id',s.dealer_id,'state',s.state,'net_amount_vnd',s.net_amount_vnd,
 'finalized_at',s.finalized_at,'payment_id',s.pt_wage_payment_id,'statement_hash',s.statement_hash,
 'covered_from',coverage.covered_from,'covered_to',coverage.covered_to);
END $function$$ddl$,E'\r\n',E'\n'); END;$install$;
COMMIT;
