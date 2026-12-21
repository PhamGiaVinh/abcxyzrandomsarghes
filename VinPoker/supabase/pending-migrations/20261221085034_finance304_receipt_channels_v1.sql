-- Pending TEST only. Alternate to 20261029100837 on the canonical304 summary.
-- After 20261029100324, before 20261029102508. Never rewrite the summary or receipts.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
DO $patch$
DECLARE
 h pg_proc%ROWTYPE;
 f pg_proc%ROWTYPE;
 after_fn pg_proc%ROWTYPE;
 body text;
 old_sum text:='coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid),0) AS rake,';
 new_sum text:=$sums$coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid),0) AS rake,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND coalesce(reference_code,'') NOT LIKE 'CASH-%' AND coalesce(reference_code,'') NOT LIKE 'REENTRY-%'),0) AS rake_online,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND reference_code LIKE 'CASH-%'),0) AS rake_offline,
   coalesce(sum(coalesce(snap_rake,0)) FILTER(WHERE valid AND reference_code LIKE 'REENTRY-%'),0) AS rake_reentry,$sums$;
 old_json text:=$key$  'serviceFee',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.service,0) END,$key$;
 new_json text:=$keys$  'rakeOnline',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_online,0) END,
  'rakeOffline',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_offline,0) END,
  'rakeReentry',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.rake_reentry,0) END,
  'serviceFee',CASE WHEN coalesce(a.unavailable_buys,0)=0 THEN coalesce(a.service,0) END,$keys$;
BEGIN
 old_sum:=replace(old_sum,chr(13),'');
 old_json:=replace(old_json,chr(13),'');
 new_sum:=replace(new_sum,chr(13),'');
 new_json:=replace(new_json,chr(13),'');
 SELECT * INTO STRICT h FROM pg_proc WHERE oid='floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure;
 SELECT * INTO STRICT f FROM pg_proc WHERE oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;
 body:=replace(pg_get_functiondef(h.oid),chr(13),'');
 IF current_user<>'postgres' OR h.proowner<>'postgres'::regrole
 OR md5(body) IS DISTINCT FROM 'f84daa2b38db0006c8ab3305229bce17'
 OR md5(replace(pg_get_functiondef(f.oid),chr(13),'')) IS DISTINCT FROM '2836fc44cbc74dcdbd47bffeaca387bd'
 OR f.proowner<>'postgres'::regrole
 OR f.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 OR md5(replace(pg_get_functiondef('public.get_owner_tour_rake_live_v1(uuid)'::regprocedure),chr(13),'')) IS DISTINCT FROM '686ab246353b816a2616ff93abbda7d1'
 OR h.proacl::text IS DISTINCT FROM '{postgres=X/postgres}'
 OR has_function_privilege('authenticated',h.oid,'EXECUTE')
 OR has_function_privilege('service_role',h.oid,'EXECUTE')
 THEN RAISE EXCEPTION 'receipt304_parent_drift'; END IF;
 IF cardinality(string_to_array(body,old_sum))<>2 OR cardinality(string_to_array(body,old_json))<>2
 THEN RAISE EXCEPTION 'receipt304_anchor_drift'; END IF;
 EXECUTE replace(replace(body,old_sum,new_sum),old_json,new_json);
 SELECT * INTO STRICT after_fn FROM pg_proc WHERE oid=h.oid;
 IF md5(replace(pg_get_functiondef(after_fn.oid),chr(13),'')) IS DISTINCT FROM '60537cb545e0c12086fe25840fbc5f1c'
 OR after_fn.proacl IS DISTINCT FROM h.proacl OR after_fn.proowner<>h.proowner
 OR after_fn.prosecdef<>h.prosecdef OR after_fn.provolatile<>h.provolatile
 OR after_fn.proconfig IS DISTINCT FROM h.proconfig
 THEN RAISE EXCEPTION 'receipt304_result_drift'; END IF;
END $patch$;
COMMIT;
