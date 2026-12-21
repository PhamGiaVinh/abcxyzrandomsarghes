-- Requires source attribution 373 and prepared line waste 20261221142007.
-- Recognize the liability once when recorded. Cash settlement is a separate event.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE floor_private.fnb_waste_report_backup_v1(
 signature text PRIMARY KEY, original_ddl text NOT NULL, applied_hash text NOT NULL
);
ALTER TABLE floor_private.fnb_waste_report_backup_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_waste_report_backup_v1 FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE
 facts regprocedure:='floor_private.fnb_recognition_facts_v1(uuid[],timestamptz,timestamptz)'::regprocedure;
 report regprocedure:='public.fnb_get_report(timestamptz,timestamptz,uuid)'::regprocedure;
 old_facts text:=replace(pg_get_functiondef(facts),chr(13),'');
 old_report text:=replace(pg_get_functiondef(report),chr(13),'');
BEGIN
 IF md5(old_facts)<>'5e2d63b37b396e505ce4e93ac3a53599' OR md5(old_report)<>'ac3ac63fc5eb7279a203eba3241a00f8'
 THEN RAISE EXCEPTION 'fnb_report_373_dependency_drift'; END IF;

 EXECUTE replace(old_facts,$anchor$SELECT o.id,o.club_id,'comp_sale'$anchor$,$insert$
 SELECT w.order_id,w.club_id,'refund',w.recorded_at,-w.refund_due_vnd::numeric,
        0::numeric,0::numeric,o.table_ref,o.player_ref
 FROM floor_private.fnb_line_waste_refund_v1 w
 JOIN public.fnb_orders o ON o.id=w.order_id AND o.club_id=w.club_id
 WHERE w.club_id=ANY(p_clubs) AND w.recorded_at BETWEEN p_from AND p_to
 UNION ALL
 SELECT o.id,o.club_id,'comp_sale'$insert$);

 EXECUTE replace(old_report,'    JOIN sale s ON s.id = oi.order_id',$insert$    JOIN sale s ON s.id = oi.order_id
    UNION ALL
    SELECT oi.menu_item_id,oi.name_snapshot,-s.qty::numeric,-w.refund_due_vnd::numeric
    FROM floor_private.fnb_line_waste_refund_v1 w
    JOIN floor_private.fnb_paid_line_snapshot_v1 s ON s.line_id=w.line_id AND s.order_id=w.order_id
    JOIN public.fnb_order_items oi ON oi.id=w.line_id AND oi.order_id=w.order_id
    WHERE w.club_id=ANY(v_scope) AND w.recorded_at BETWEEN p_from AND p_to$insert$);

 IF pg_get_functiondef(facts)=old_facts OR pg_get_functiondef(report)=old_report THEN
  RAISE EXCEPTION 'fnb_report_patch_missing';
 END IF;
 INSERT INTO floor_private.fnb_waste_report_backup_v1 VALUES
 ('floor_private.fnb_recognition_facts_v1(uuid[],timestamptz,timestamptz)',old_facts,md5(pg_get_functiondef(facts))),
 ('public.fnb_get_report(timestamptz,timestamptz,uuid)',old_report,md5(pg_get_functiondef(report)));
END $patch$;
COMMIT;
