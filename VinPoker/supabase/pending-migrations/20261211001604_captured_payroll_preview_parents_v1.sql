-- Exact LF capture path for immutable140/141. No archived source replay.
-- Only club-calculator CRLF guard becomes its pinned LF guard; original patches/grants stay exact.
-- Installer and complete function definitions/ACLs/owners pinned before either patch.
-- No salary/rate/history/receipt writes. Actual version20261211001604 must be recorded.
-- Recovery: transaction rollback or reviewed forward containment preserving scoped/private access;
-- never restore the global club_admin read branch or direct private calculator grants.
BEGIN;
SET LOCAL search_path=public,pg_temp;
DO $captured_parent$ DECLARE r record;p record;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_payroll_preview_parent_drift' USING ERRCODE='55000';END IF;
 IF(SELECT count(*)FROM pg_proc f JOIN pg_namespace s ON s.oid=f.pronamespace WHERE s.nspname='public'AND f.proname IN('calculate_club_payroll','calculate_dealer_payroll'))<>2 THEN RAISE EXCEPTION 'captured_payroll_preview_parent_drift' USING ERRCODE='55000';END IF;
 FOR r IN SELECT*FROM(VALUES
 ('public.calculate_club_payroll(uuid,date,date)','2d31d9a3f20e3699ada6be081fb08dd6','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
 ('public.calculate_dealer_payroll(uuid,date,date,integer)','da941d96d4e0b1852279a340961eb74e','{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 )AS expected(signature,full_md5,acl)LOOP
 SELECT pg_get_functiondef(f.oid)AS definition,f.proowner::regrole::text AS owner,f.proacl::text AS acl INTO p FROM pg_proc f WHERE oid=to_regprocedure(r.signature);
 IF NOT FOUND OR p.owner<>'postgres'OR p.acl IS DISTINCT FROM r.acl OR md5(p.definition)IS DISTINCT FROM r.full_md5 THEN RAISE EXCEPTION 'captured_payroll_preview_parent_drift' USING ERRCODE='55000';END IF;
 END LOOP;
END $captured_parent$;
-- BEGIN unchanged140 patch, except exact LF club-calculator predecessor hash.
-- CLI candidate 20261018092905; reserved local forward140, NOT LIVE.
-- Keep the calculator private to existing server-owned payroll wrappers.
-- Preserve existing default26 for both NULL setting and absent settings row.
-- No saved payroll, money, rate, break, OT, tax or history mutations.

SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='20s';
DO $patch$
DECLARE target regprocedure:='public.calculate_dealer_payroll(uuid,date,date,integer)'::regprocedure;
 original text; replacement text; definition text; body text;
 needle text:=$old$  SELECT COALESCE(standard_shifts_per_month, 26) INTO v_standard_shifts
  FROM public.club_settings
  WHERE club_id = v_dealer.club_id;$old$;
 substituted text:=$new$  SELECT COALESCE((SELECT standard_shifts_per_month
    FROM public.club_settings WHERE club_id = v_dealer.club_id), 26)
  INTO v_standard_shifts;$new$;
BEGIN
 SELECT prosrc INTO original FROM pg_proc WHERE oid=target;
 IF current_user<>'postgres' OR md5(original)<>'768e38563eb1385b7953a91649b59f60'
  OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=target)<>'postgres'
  OR (SELECT proconfig FROM pg_proc WHERE oid=target) IS DISTINCT FROM ARRAY['search_path=public']::text[]
  OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.calculate_club_payroll(uuid,date,date)'::regprocedure)<>'17a46472999fcff9150a3e2c168eb952' THEN
  RAISE EXCEPTION 'payroll140_reviewed_baseline_drift';END IF;
 IF length(original)-length(replace(original,needle,''))<>length(needle) THEN
  RAISE EXCEPTION 'payroll140_default_anchor_drift';END IF;
 replacement:=replace(original,needle,substituted);
 definition:=pg_get_functiondef(target);
 IF position(original IN definition)=0 THEN RAISE EXCEPTION 'payroll140_definition_drift';END IF;
 EXECUTE replace(definition,original,replacement);
 SELECT prosrc INTO body FROM pg_proc WHERE oid=target;
 IF body IS DISTINCT FROM replacement THEN RAISE EXCEPTION 'payroll140_source_postcheck_failed';END IF;
END;
$patch$;
REVOKE ALL ON FUNCTION public.calculate_dealer_payroll(uuid,date,date,integer) FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF has_function_privilege('anon','public.calculate_dealer_payroll(uuid,date,date,integer)','EXECUTE')
  OR has_function_privilege('authenticated','public.calculate_dealer_payroll(uuid,date,date,integer)','EXECUTE')
  OR has_function_privilege('service_role','public.calculate_dealer_payroll(uuid,date,date,integer)','EXECUTE') THEN
  RAISE EXCEPTION 'payroll140_direct_calculator_still_exposed';END IF;
 IF NOT has_function_privilege('authenticated','public.calculate_club_payroll(uuid,date,date)','EXECUTE') THEN
  RAISE EXCEPTION 'payroll140_wrapper_unavailable';END IF;
END $$;


-- BEGIN unchanged141 patch, except exact LF club-calculator predecessor hash.
-- CLI candidate20261018093200, local forward141; NOT LIVE.
-- A global club_admin label is not membership in the requested club.
-- Preserve superadmin and all existing exact-club role branches and formulas.
-- Recovery: containment140 suspends preview; never restore cross-tenant reads.

SET LOCAL lock_timeout='5s';
DO $$
DECLARE target regprocedure:='public.calculate_club_payroll(uuid,date,date)'::regprocedure;
 body text; patched text; definition text; acl aclitem[];
 needle text:=$old$public.has_role(auth.uid(), 'club_admin'::public.app_role)$old$;
BEGIN
 SELECT prosrc,proacl INTO body,acl FROM pg_proc WHERE oid=target;
 IF current_user<>'postgres' OR md5(body)<>'17a46472999fcff9150a3e2c168eb952'
  OR (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid=target)<>'postgres'
  OR length(body)-length(replace(body,needle,''))<>length(needle) THEN
  RAISE EXCEPTION 'payroll141_reviewed_wrapper_drift';END IF;
 patched:=replace(body,needle,'false /* payroll141_global_role_not_club_membership */');
 definition:=pg_get_functiondef(target);
 IF position(body IN definition)=0 THEN RAISE EXCEPTION 'payroll141_definition_drift';END IF;
 EXECUTE replace(definition,body,patched);
 IF (SELECT prosrc FROM pg_proc WHERE oid=target) IS DISTINCT FROM patched
  OR (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl THEN
  RAISE EXCEPTION 'payroll141_source_or_acl_postcheck_failed';END IF;
END $$;


COMMIT;
