BEGIN;
CREATE TABLE floor_private.fnb_order_session_v1 (
 order_id uuid PRIMARY KEY REFERENCES public.fnb_orders(id),
 club_id uuid NOT NULL,
 receipt jsonb NOT NULL
);
ALTER TABLE floor_private.fnb_order_session_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_order_session_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.fnb_session_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RAISE EXCEPTION 'FNB_SESSION_IMMUTABLE';
END $$;
REVOKE ALL ON FUNCTION floor_private.fnb_session_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON floor_private.fnb_order_session_v1
FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_session_immutable_v1();

CREATE FUNCTION public.fnb_session_guest_create_order(p_token text,p_seat smallint DEFAULT NULL,
 p_customer_name text DEFAULT NULL,p_note text DEFAULT NULL,p_lines jsonb DEFAULT '[]',
 p_payment_method text DEFAULT 'cash',p_client_request_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 tok public.fnb_table_qr_tokens;
 candidate jsonb;
 captured jsonb;
 outcome jsonb;
 request_key text:=nullif(btrim(p_client_request_id),'');
BEGIN
 IF NOT has_function_privilege(current_setting('role'),'public.fnb_guest_create_order(text,smallint,text,text,jsonb,text,text)','EXECUTE') THEN
   RAISE insufficient_privilege;
 END IF;
 IF request_key IS NULL THEN RETURN jsonb_build_object('error','INVALID_INPUT'); END IF;
 SELECT * INTO tok FROM public.fnb_table_qr_tokens WHERE token=p_token AND is_active FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','TOKEN_INVALID'); END IF;
 IF NOT EXISTS(SELECT FROM floor_private.fnb_guest_request_receipts_v1 WHERE token_id=tok.id AND request_id=request_key) THEN
    FOR candidate IN
      SELECT jsonb_build_object('table_id',g.id,'table_name',g.table_name,'session_id',s.id,'tournament_id',s.tournament_id)
      FROM public.game_tables g JOIN public.table_sessions s ON s.game_table_id=g.id
      WHERE g.id=tok.table_ref AND g.club_id=tok.club_id AND g.status='active'
        AND s.closed_at IS NULL AND s.club_id=g.club_id
        AND NOT EXISTS (SELECT 1 FROM public.table_sessions z WHERE z.game_table_id=g.id AND z.closed_at IS NULL AND z.id<>s.id)
        AND (s.session_type IN ('cash','vip') OR (s.session_type='tournament' AND 1=(
          SELECT count(*) FROM public.tournament_tables tt JOIN public.tournaments t ON t.id=tt.tournament_id
          WHERE tt.table_session_id=s.id AND tt.game_table_id=g.id AND tt.tournament_id=s.tournament_id
            AND (tt.table_id IS NULL OR tt.table_id=g.id) AND tt.status='active' AND t.club_id=g.club_id
            AND t.status IN ('registering','drawing','active','live','break','final_table'))))
      FOR SHARE OF g,s
    LOOP
      captured:=candidate;
    END LOOP;
 END IF;
 outcome:=public.fnb_guest_create_order(p_token,p_seat,p_customer_name,p_note,p_lines,p_payment_method,request_key);
 IF captured IS NOT NULL AND outcome->>'status'='ok' AND NOT coalesce((outcome->>'idempotent')::boolean,false) THEN
   INSERT INTO floor_private.fnb_order_session_v1(order_id,club_id,receipt)
   SELECT o.id,o.club_id,captured FROM public.fnb_orders o
   JOIN floor_private.fnb_guest_request_receipts_v1 r ON r.order_id=o.id AND r.token_id=tok.id AND r.request_id=request_key
   WHERE o.id=(outcome->>'order_id')::uuid AND o.club_id=tok.club_id AND o.table_ref=tok.table_ref
     AND o.source='table' AND o.guest_seat IS NOT DISTINCT FROM p_seat;
   IF NOT FOUND THEN RAISE EXCEPTION 'FNB_SESSION_MISMATCH'; END IF;
 END IF;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.fnb_session_guest_create_order(text,smallint,text,text,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_session_guest_create_order(text,smallint,text,text,jsonb,text,text) TO anon;
DO $grant$
BEGIN
 IF has_function_privilege('authenticated','public.fnb_guest_create_order(text,smallint,text,text,jsonb,text,text)','EXECUTE') THEN
   GRANT EXECUTE ON FUNCTION public.fnb_session_guest_create_order(text,smallint,text,text,jsonb,text,text) TO authenticated;
 END IF;
END $grant$;
CREATE FUNCTION public.fnb_order_sessions_v1(p_club_id uuid,p_order_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL OR NOT coalesce(public.is_club_fnb(u,p_club_id) OR public.is_club_owner(u,p_club_id),false)
 OR cardinality(p_order_ids)>100 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_object_agg(s.order_id,s.receipt),'{}') FROM floor_private.fnb_order_session_v1 s
 JOIN public.fnb_orders o ON o.id=s.order_id AND o.club_id=s.club_id AND o.table_ref=(s.receipt->>'table_id')::uuid
 WHERE s.club_id=p_club_id AND s.order_id=ANY(p_order_ids));
END $$;
REVOKE ALL ON FUNCTION public.fnb_order_sessions_v1(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_order_sessions_v1(uuid,uuid[]) TO authenticated;
COMMIT;
