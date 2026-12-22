-- Pending only after 374 and 20261222221838. Preserve existing audit proofs.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE
 f regprocedure:='floor_private.wage_split_saved_pt_v1(jsonb)'::regprocedure;
 src text:=replace(pg_get_functiondef(f),chr(13),'');
BEGIN
 IF current_user<>'postgres' OR md5(src)<>'395309370e9f7f541297e02ed3291525'
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=f AND proowner='postgres'::regrole
 AND proacl='{postgres=X/postgres}'::aclitem[])
 THEN RAISE EXCEPTION 'unexpected wage reader'; END IF;
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='floor_private.dealer_session_evidence_v1'::regclass
   AND relrowsecurity AND relowner='postgres'::regrole)
 THEN RAISE EXCEPTION 'private evidence required'; END IF;
 src:=replace(src,$a$WHERE v.row_id=a.id))ORDER BY a.id$a$,$b$WHERE v.row_id=a.id))
   || coalesce((SELECT jsonb_build_object('direct',jsonb_build_array(to_jsonb(i),to_jsonb(o)))
    FROM floor_private.dealer_session_evidence_v1 i
    JOIN floor_private.dealer_session_evidence_v1 o USING
     (assignment_id,club_id,dealer_id,attendance_id,table_id,table_session_id,tournament_id,assigned_at)
    WHERE i.assignment_id=a.id AND i.event='assigned' AND i.version=0 AND i.released_at IS NULL
     AND o.event='completed' AND o.version=1 AND o.version=a.version AND o.released_at=a.released_at
     AND i.assigned_at=a.assigned_at AND i.club_id=a.club_id AND i.dealer_id=a.dealer_id
     AND i.attendance_id=a.attendance_id AND i.table_id=a.table_id
     AND i.table_session_id=a.table_session_id AND i.tournament_id=s.tournament_id
     AND EXISTS(SELECT FROM pg_catalog.pg_class c
      WHERE c.oid='floor_private.dealer_session_evidence_v1'::regclass
       AND c.relrowsecurity AND c.relowner='postgres'::regrole
       AND NOT EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r
        WHERE has_table_privilege(r,'floor_private.dealer_session_evidence_v1','INSERT,UPDATE,DELETE,TRUNCATE')
           OR has_any_column_privilege(r,'floor_private.dealer_session_evidence_v1','INSERT,UPDATE'))))
    ,'{}'::jsonb) ORDER BY a.id$b$);
 src:=replace(src,$a$AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')v WHERE v->>'new_status'='assigned'$a$,
 $b$AND ((raw ? 'direct' AND raw->'audit'='[]'::jsonb) OR (
     EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')v WHERE v->>'new_status'='assigned'$b$);
 src:=replace(src,'AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(part)x WHERE',
 ')) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(part)x WHERE');
 EXECUTE src;
 IF md5(replace(pg_get_functiondef(f),chr(13),''))<>'0be28177c55a806a2efc672a75240a56' THEN RAISE EXCEPTION 'reader patch mismatch'; END IF;
END $patch$;
COMMIT;
