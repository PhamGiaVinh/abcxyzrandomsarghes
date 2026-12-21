-- Enrich only the validated response after bank instruction verification.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE
 f regprocedure:='public.fnb_guest_order_status(text,uuid)'::regprocedure;
 src text:=replace(pg_get_functiondef(f),chr(13),'');
 anchor text:=$a$ RETURN jsonb_build_object('status','ok','order',jsonb_build_object('id',ord.id,$a$;
 addition text:=$body$ IF ord.status IN ('paid','shipped') AND ord.paid_at IS NOT NULL THEN
  SELECT jsonb_agg(CASE WHEN w.line_id IS NULL THEN x.item
   ELSE x.item || jsonb_build_object('refund_due_vnd',w.refund_due_vnd) END ORDER BY x.seq)
  INTO items
  FROM jsonb_array_elements(items) WITH ORDINALITY AS x(item,seq)
  LEFT JOIN floor_private.fnb_line_waste_refund_v1 w
   ON w.club_id=ord.club_id AND w.order_id=ord.id AND w.line_id=(x.item->>'id')::uuid;
 END IF;
$body$;
BEGIN
 PERFORM 'floor_private.fnb_line_waste_refund_v1'::regclass;
 IF md5(src)<>'53b2ad28dc283b0e077cf508f690a12f'
 OR length(src)-length(replace(src,anchor,''))<>length(anchor)
 THEN RAISE EXCEPTION 'guest_bank_status_parent_drift'; END IF;
 EXECUTE replace(src,anchor,addition||anchor);
END $patch$;
COMMIT;
