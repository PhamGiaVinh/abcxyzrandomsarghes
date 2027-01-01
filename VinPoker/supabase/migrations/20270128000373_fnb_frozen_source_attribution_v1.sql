-- CLI scaffold20261130183724, checked forward slot373. BUILD, not production GO.
-- ROLLBACK/HOLD: source_snapshot_enabled=false stops new capture; retain immutable
-- facts and qualified readers. Never backfill source from a table's current tour.
-- Restore data with capture triggers disabled, then restore exact saved snapshots.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
DO $guard$
DECLARE expected record; actual record;
BEGIN
 FOR expected IN SELECT * FROM(VALUES
  ('public.fnb_get_report(timestamptz,timestamptz,uuid)','c0bf4dc05d64f951a551f5778a5d9ba9','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.fnb_create_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,uuid,uuid)','e20111c84f735ba2c5b730240b93eafc','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.fnb_create_comp_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,text)','0e6668213a67172a6fc0eefe41f7f5b9','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('floor_private.fnb_cancel_cogs_reversal_v1(uuid,bigint,timestamptz)','82f7b9c2d61876c03f2cb74133a85bec','{postgres=X/postgres}')
 )e(identity,definition_hash,acl) LOOP
  SELECT p.proowner,p.proacl::text acl,md5(replace(pg_get_functiondef(p.oid),chr(13),'')) definition_hash
   INTO STRICT actual FROM pg_proc p WHERE p.oid=expected.identity::regprocedure;
  IF actual.proowner<>'postgres'::regrole OR actual.definition_hash IS DISTINCT FROM expected.definition_hash
   OR actual.acl IS DISTINCT FROM expected.acl THEN
   RAISE EXCEPTION 'fnb_source373_dependency_drift: %',expected.identity;
  END IF;
 END LOOP;
 IF (SELECT nspowner FROM pg_namespace WHERE nspname='floor_private')<>'postgres'::regrole
 OR to_regclass('floor_private.fnb_order_source_snapshot_v1') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE (n.nspname='floor_private' AND p.proname IN('fnb_source_immutable_v1',
    'fnb_source_setting_guard_v1','capture_fnb_order_source_v1','fnb_recognition_facts_v1'))
    OR(n.nspname='public' AND p.proname='fnb_get_source_attribution_v1'))
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.fnb_settings'::regclass
   AND attname='source_snapshot_enabled' AND NOT attisdropped) THEN
  RAISE EXCEPTION 'fnb_source373_namespace_or_source_collision';
 END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS floor_private.fnb_order_source_snapshot_v1(
 order_id uuid PRIMARY KEY REFERENCES public.fnb_orders(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 version integer NOT NULL DEFAULT 1 CHECK(version=1),
 source_kind text NOT NULL CHECK(source_kind IN('tournament','unallocated')),
 reason text NOT NULL,
 tournament_id uuid,tournament_name text,series_id uuid,
 game_table_id uuid,table_session_id uuid,tournament_table_id uuid,
 entry_id uuid,seat_id uuid,player_id uuid,
 control_epoch bigint,session_revision bigint,
 capture_started_at timestamptz NOT NULL,captured_at timestamptz NOT NULL,
 observed_snapshot text NOT NULL,
 CHECK((source_kind='tournament' AND tournament_id IS NOT NULL AND tournament_name IS NOT NULL
  AND game_table_id IS NOT NULL AND table_session_id IS NOT NULL AND tournament_table_id IS NOT NULL)
 OR(source_kind='unallocated' AND tournament_id IS NULL AND tournament_name IS NULL
  AND game_table_id IS NULL AND table_session_id IS NULL AND tournament_table_id IS NULL
  AND entry_id IS NULL AND seat_id IS NULL AND player_id IS NULL)),
 CHECK(series_id IS NULL), -- No authoritative tournament→series relation in this schema.
 CHECK((entry_id IS NULL AND seat_id IS NULL AND player_id IS NULL)
  OR(entry_id IS NOT NULL AND seat_id IS NOT NULL AND player_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS fnb_source_club_tour_v1
 ON floor_private.fnb_order_source_snapshot_v1(club_id,tournament_id);
ALTER TABLE floor_private.fnb_order_source_snapshot_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_order_source_snapshot_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION floor_private.fnb_source_immutable_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'fnb_order_source_immutable' USING ERRCODE='55000';END $$;
CREATE TRIGGER fnb_source_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.fnb_order_source_snapshot_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_source_immutable_v1();

ALTER TABLE public.fnb_settings ADD COLUMN IF NOT EXISTS source_snapshot_enabled boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION floor_private.fnb_source_setting_guard_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF((TG_OP='INSERT' AND NEW.source_snapshot_enabled)
 OR(TG_OP='UPDATE' AND NEW.source_snapshot_enabled IS DISTINCT FROM OLD.source_snapshot_enabled))
 AND current_user<>'postgres' AND NOT pg_has_role(current_user,'service_role','USAGE') THEN
  RAISE EXCEPTION 'fnb_source_activation_requires_controlled_release' USING ERRCODE='42501';
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER fnb_source_setting_guard_v1 BEFORE INSERT OR UPDATE ON public.fnb_settings
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_source_setting_guard_v1();

CREATE OR REPLACE FUNCTION floor_private.capture_fnb_order_source_v1() RETURNS trigger
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE contexts jsonb:='[]';ctx jsonb;kind text:='unallocated';why text:='source_unavailable';
 started timestamptz:=clock_timestamp();finished timestamptz;observed text;enabled boolean;
BEGIN
 IF NOT coalesce((SELECT source_snapshot_enabled FROM public.fnb_settings WHERE club_id=NEW.club_id),false) THEN RETURN NEW;END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN why:='isolation_unverified';
 ELSIF NEW.created_at IS DISTINCT FROM transaction_timestamp() THEN why:='historical_import';
 ELSIF NEW.table_ref IS NULL AND NEW.player_ref IS NULL THEN why:='no_canonical_reference';
 ELSE
  -- ONE fresh SPI statement in a VOLATILE trigger. No new Floor/QR row locks.
  -- Stable context at this MVCC snapshot is frozen; no later table re-resolution.
  WITH open_sessions AS (
   SELECT s.*,count(*)OVER(PARTITION BY s.game_table_id)open_count
   FROM public.table_sessions s WHERE s.closed_at IS NULL
  ), contexts AS (
   SELECT t.id tournament_id,t.name tournament_name,g.id game_table_id,s.id table_session_id,
    tt.id tournament_table_id,e.id entry_id,ts.id seat_id,ts.player_id,
    s.control_epoch,s.revision session_revision
   FROM public.game_tables g JOIN open_sessions s ON s.game_table_id=g.id
   JOIN public.tournament_tables tt ON tt.table_session_id=s.id AND tt.game_table_id=g.id
    AND tt.tournament_id=s.tournament_id AND(tt.table_id IS NULL OR tt.table_id=g.id) AND tt.status='active'
   JOIN public.tournaments t ON t.id=tt.tournament_id AND t.club_id=g.club_id
   LEFT JOIN public.tournament_seats ts ON NEW.player_ref IS NOT NULL AND ts.player_id=NEW.player_ref
    AND ts.tournament_id=t.id AND coalesce(ts.tournament_table_id,ts.table_id)=tt.id
    AND(ts.table_id IS NULL OR ts.table_id=tt.id) AND ts.table_session_id=s.id
    AND ts.status='active' AND ts.is_active AND ts.seat_number BETWEEN 1 AND tt.max_seats
   LEFT JOIN public.tournament_entries e ON e.id=ts.entry_id AND e.tournament_id=t.id
    AND e.player_id=ts.player_id AND e.entry_no=ts.entry_number AND e.status='seated'
    AND e.table_id=g.id AND e.seat_id=ts.id AND e.seat_number=ts.seat_number
   WHERE g.club_id=NEW.club_id AND g.operational_status='available'
    AND s.club_id=g.club_id AND s.session_type='tournament' AND s.open_count=1
    AND t.status IN('registering','drawing','active','live','break','final_table')
    AND(NEW.table_ref IS NULL OR NEW.table_ref=g.id)
    AND(NEW.player_ref IS NULL OR e.id IS NOT NULL)
    AND 1=(SELECT count(*)FROM public.tournament_tables x JOIN public.tournaments tx ON tx.id=x.tournament_id
     WHERE x.table_session_id=s.id AND x.game_table_id=g.id AND x.tournament_id=s.tournament_id
      AND(x.table_id IS NULL OR x.table_id=g.id) AND x.status='active' AND tx.club_id=g.club_id
      AND tx.status IN('registering','drawing','active','live','break','final_table'))
  )
  SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]'),clock_timestamp(),pg_current_snapshot()::text,
   coalesce((SELECT source_snapshot_enabled FROM public.fnb_settings WHERE club_id=NEW.club_id),false)
   INTO contexts,finished,observed,enabled FROM contexts c;
  IF NOT enabled THEN RETURN NEW;END IF;
  IF jsonb_array_length(contexts)=1 THEN ctx:=contexts->0;kind:='tournament';why:='canonical_at_creation';
  ELSIF jsonb_array_length(contexts)>1 THEN why:='ambiguous_canonical_reference';
  ELSE why:='canonical_reference_unavailable';END IF;
 END IF;
 INSERT INTO floor_private.fnb_order_source_snapshot_v1(order_id,club_id,source_kind,reason,
  tournament_id,tournament_name,game_table_id,table_session_id,tournament_table_id,entry_id,seat_id,player_id,
  control_epoch,session_revision,capture_started_at,captured_at,observed_snapshot)
 VALUES(NEW.id,NEW.club_id,kind,why,(ctx->>'tournament_id')::uuid,ctx->>'tournament_name',
  (ctx->>'game_table_id')::uuid,(ctx->>'table_session_id')::uuid,(ctx->>'tournament_table_id')::uuid,
  (ctx->>'entry_id')::uuid,(ctx->>'seat_id')::uuid,(ctx->>'player_id')::uuid,
  (ctx->>'control_epoch')::bigint,(ctx->>'session_revision')::bigint,started,
  coalesce(finished,clock_timestamp()),coalesce(observed,pg_current_snapshot()::text));
 RETURN NEW;
END $$;
CREATE TRIGGER fnb_capture_order_source_v1 AFTER INSERT ON public.fnb_orders
 FOR EACH ROW EXECUTE FUNCTION floor_private.capture_fnb_order_source_v1();

CREATE OR REPLACE FUNCTION floor_private.fnb_recognition_facts_v1(p_clubs uuid[],p_from timestamptz,p_to timestamptz)
 RETURNS TABLE(order_id uuid,club_id uuid,leg text,recog_at timestamptz,revenue numeric,cogs numeric,comp_cogs numeric,table_ref uuid,player_ref uuid)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT o.id,o.club_id,'sale',o.paid_at,o.subtotal_vnd::numeric,o.cogs_vnd::numeric,0::numeric,o.table_ref,o.player_ref
 FROM public.fnb_orders o WHERE o.club_id=ANY(p_clubs) AND o.paid_at IS NOT NULL
  AND o.paid_at BETWEEN p_from AND p_to AND NOT coalesce(o.is_comp,false)
 UNION ALL
 SELECT o.id,o.club_id,'refund',o.cancelled_at,-o.subtotal_vnd::numeric,
  -floor_private.fnb_cancel_cogs_reversal_v1(o.id,o.cogs_vnd,o.shipped_at),0::numeric,o.table_ref,o.player_ref
 FROM public.fnb_orders o WHERE o.club_id=ANY(p_clubs) AND o.status='cancelled' AND o.paid_at IS NOT NULL
  AND o.cancelled_at BETWEEN p_from AND p_to AND NOT coalesce(o.is_comp,false)
 UNION ALL
 SELECT o.id,o.club_id,'comp_sale',o.paid_at,0::numeric,0::numeric,o.cogs_vnd::numeric,o.table_ref,o.player_ref
 FROM public.fnb_orders o WHERE o.club_id=ANY(p_clubs) AND coalesce(o.is_comp,false)
  AND o.paid_at IS NOT NULL AND o.paid_at BETWEEN p_from AND p_to
 UNION ALL
 SELECT o.id,o.club_id,'comp_cancel',o.cancelled_at,0::numeric,0::numeric,
  -floor_private.fnb_cancel_cogs_reversal_v1(o.id,o.cogs_vnd,o.shipped_at),o.table_ref,o.player_ref
 FROM public.fnb_orders o WHERE o.club_id=ANY(p_clubs) AND coalesce(o.is_comp,false)
  AND o.status='cancelled' AND o.paid_at IS NOT NULL AND o.cancelled_at BETWEEN p_from AND p_to
$$;

CREATE OR REPLACE FUNCTION public.fnb_get_source_attribution_v1(p_club_id uuid,p_from timestamptz,p_to timestamptz)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();allowed uuid[];result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_club_id IS NULL OR p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
  OR p_from>p_to OR p_to-p_from>interval '400 days' THEN RAISE EXCEPTION 'invalid_range' USING ERRCODE='22023';END IF;
 SELECT coalesce(array_agg(x),'{}') INTO allowed FROM public.fnb_club_ids(actor)x;
 IF NOT(p_club_id=ANY(allowed) OR EXISTS(SELECT 1 FROM public.club_accountants WHERE club_id=p_club_id AND user_id=actor))
 THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 WITH facts AS MATERIALIZED(
  SELECT * FROM floor_private.fnb_recognition_facts_v1(ARRAY[p_club_id],p_from,p_to)
 ),classified AS(
  SELECT f.*,coalesce(s.source_kind,'unallocated') source_kind,s.tournament_id,s.tournament_name,s.series_id,
   coalesce(s.reason,'source_not_captured') reason
  FROM facts f LEFT JOIN floor_private.fnb_order_source_snapshot_v1 s ON s.order_id=f.order_id AND s.club_id=f.club_id
 ),groups AS(
  SELECT source_kind,tournament_id,min(tournament_name) tournament_name,series_id,sum(revenue)revenue,sum(cogs)cogs,sum(comp_cogs)comp_cogs,
   count(*)recognition_count,count(DISTINCT order_id)recognized_order_count
  FROM classified GROUP BY source_kind,tournament_id,series_id
 )
 SELECT jsonb_build_object('version',1,'club_id',p_club_id,'from',p_from,'to',p_to,'as_of',clock_timestamp(),
  'series_source_available',false,'has_activity',EXISTS(SELECT 1 FROM facts),
  'source_revision',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(order_id,leg,revenue,cogs,comp_cogs,source_kind,tournament_id,tournament_name,reason)ORDER BY order_id,leg),'[]')::text)FROM classified),
  'totals',(SELECT jsonb_build_object('revenue',coalesce(sum(revenue),0),'cogs',coalesce(sum(cogs),0),
   'comp_cogs',coalesce(sum(comp_cogs),0),'contribution',coalesce(sum(revenue-cogs-comp_cogs),0),
   'recognition_count',count(*),'recognized_order_count',count(DISTINCT order_id))FROM facts),
  'groups',coalesce((SELECT jsonb_agg(jsonb_build_object('source_kind',source_kind,'tournament_id',tournament_id,
   'name',CASE WHEN source_kind='tournament' THEN tournament_name ELSE 'Chưa phân bổ' END,'series_id',series_id,
   'revenue',revenue,'cogs',cogs,'comp_cogs',comp_cogs,'contribution',revenue-cogs-comp_cogs,
   'recognition_count',recognition_count,'recognized_order_count',recognized_order_count)
   ORDER BY source_kind,tournament_name,tournament_id)FROM groups),'[]'),
  'unallocated_reasons',coalesce((SELECT jsonb_agg(jsonb_build_object('reason',reason,'orders',orders)ORDER BY reason)
   FROM(SELECT reason,count(DISTINCT order_id)orders FROM classified WHERE source_kind='unallocated' GROUP BY reason)r),'[]'))
 INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.fnb_get_report(p_from timestamp with time zone, p_to timestamp with time zone, p_club_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_all_ids uuid[];
  v_scope   uuid[];
  v_result  jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;

  SELECT COALESCE(array_agg(x), '{}') INTO v_all_ids FROM public.fnb_club_ids(v_uid) x;

  -- [ACCT] read-only report scope: accountant clubs are appended LOCALLY (never via
  -- fnb_club_ids, which also gates F&B write RPCs).
  SELECT v_all_ids || COALESCE(array_agg(ca.club_id), '{}') INTO v_all_ids
  FROM public.club_accountants ca
  WHERE ca.user_id = v_uid AND NOT (ca.club_id = ANY(v_all_ids));

  IF p_club_id IS NOT NULL THEN
    IF NOT (p_club_id = ANY(v_all_ids)) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
    v_scope := ARRAY[p_club_id];
  ELSE
    v_scope := v_all_ids;
  END IF;

  WITH
  facts AS MATERIALIZED (
    SELECT * FROM floor_private.fnb_recognition_facts_v1(v_scope,p_from,p_to)
  ),
  sale AS (
    SELECT order_id id,revenue,cogs,recog_at,table_ref,player_ref FROM facts WHERE leg='sale'
  ),
  refund AS (
    SELECT order_id id,revenue,cogs,recog_at,table_ref,player_ref FROM facts WHERE leg='refund'
  ),
  recog AS (
    SELECT id,revenue,cogs,recog_at FROM sale UNION ALL SELECT id,revenue,cogs,recog_at FROM refund
  ),
  ref_recog AS (
    SELECT id,revenue,cogs,table_ref,player_ref FROM sale
    UNION ALL SELECT id,revenue,cogs,table_ref,player_ref FROM refund
  ),
  item_recog AS (
    SELECT oi.menu_item_id, oi.name_snapshot,
           oi.qty::numeric AS qty, (oi.unit_price_snapshot * oi.qty)::numeric AS revenue
    FROM public.fnb_order_items oi
    JOIN sale s ON s.id = oi.order_id
    UNION ALL
    SELECT oi.menu_item_id, oi.name_snapshot,
           -oi.qty::numeric AS qty, -(oi.unit_price_snapshot * oi.qty)::numeric AS revenue
    FROM public.fnb_order_items oi
    JOIN public.fnb_orders o ON o.id = oi.order_id
    WHERE o.club_id = ANY(v_scope) AND o.status = 'cancelled' AND o.paid_at IS NOT NULL
      AND o.cancelled_at BETWEEN p_from AND p_to
      AND NOT COALESCE(o.is_comp, false)    -- [C]
  ),
  itms AS (
    SELECT menu_item_id, name_snapshot, SUM(qty) AS qty, SUM(revenue) AS revenue
    FROM item_recog GROUP BY menu_item_id, name_snapshot
  ),
  -- [A2] revenue/COGS grouped by the soft table ref (NULL → "Khách lẻ").
  by_table AS (
    SELECT rr.table_ref AS ref,
           COALESCE(gt.table_name, 'Khách lẻ') AS name,
           SUM(rr.revenue) AS revenue, SUM(rr.cogs) AS cogs, COUNT(DISTINCT rr.id) AS cnt
    FROM ref_recog rr
    LEFT JOIN public.game_tables gt ON gt.id = rr.table_ref
    GROUP BY rr.table_ref, gt.table_name
  ),
  -- [A2] revenue/COGS grouped by the soft player ref (NULL → "Khách lẻ").
  by_player AS (
    SELECT rr.player_ref AS ref,
           COALESCE(pr.display_name,
                    CASE WHEN rr.player_ref IS NULL THEN 'Khách lẻ' ELSE left(rr.player_ref::text, 6) END) AS name,
           SUM(rr.revenue) AS revenue, SUM(rr.cogs) AS cogs, COUNT(DISTINCT rr.id) AS cnt
    FROM ref_recog rr
    LEFT JOIN public.profiles pr ON pr.user_id = rr.player_ref
    GROUP BY rr.player_ref, pr.display_name
  ),
  status_rows AS (
    SELECT status::text AS status, COUNT(*) AS cnt
    FROM public.fnb_orders
    WHERE club_id = ANY(v_scope) AND created_at BETWEEN p_from AND p_to
    GROUP BY status
  ),
  low AS (
    SELECT id, name, on_hand, low_stock_threshold, stock_unit
    FROM public.fnb_ingredients
    WHERE club_id = ANY(v_scope) AND is_active AND on_hand <= low_stock_threshold
  ),
  daily AS (
    SELECT to_char(recog_at, 'YYYY-MM-DD') AS d, SUM(revenue) AS revenue, SUM(cogs) AS cogs
    FROM recog GROUP BY to_char(recog_at, 'YYYY-MM-DD')
  ),
  -- [C] comp recognition: sale@paid_at (revenue=0, cogs=cogs_vnd) + cancel reversal.
  comp_sale AS (
    SELECT order_id id,comp_cogs cogs FROM facts WHERE leg='comp_sale'
  ),
  comp_cancel AS (
    SELECT order_id id,comp_cogs cogs_reversal FROM facts WHERE leg='comp_cancel'
  )
  SELECT jsonb_build_object(
    'revenue',     (SELECT COALESCE(SUM(revenue), 0) FROM recog),
    'cogs',        (SELECT COALESCE(SUM(cogs), 0) FROM recog),
    'grossProfit', (SELECT COALESCE(SUM(revenue), 0) - COALESCE(SUM(cogs), 0) FROM recog),
    'orderCount',  (SELECT COUNT(*) FROM sale),
    'statusCounts',(SELECT COALESCE(jsonb_object_agg(status, cnt), '{}'::jsonb) FROM status_rows),
    'topItems',    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'menuItemId', menu_item_id, 'name', name_snapshot, 'qty', qty, 'revenue', revenue)
                       ORDER BY revenue DESC), '[]'::jsonb)
                    FROM (SELECT * FROM itms WHERE qty <> 0 OR revenue <> 0 ORDER BY revenue DESC LIMIT 10) t),
    'lowStock',    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'ingredientId', id, 'name', name, 'onHand', on_hand,
                       'threshold', low_stock_threshold, 'unit', stock_unit)
                       ORDER BY (on_hand - low_stock_threshold)), '[]'::jsonb)
                    FROM low),
    'dailyTrend',  (SELECT COALESCE(jsonb_agg(jsonb_build_object('date', d, 'revenue', revenue, 'cogs', cogs)
                       ORDER BY d), '[]'::jsonb)
                    FROM daily),
    -- [C] comp stats: issued this period + net COGS (after any pre-ship cancellations).
    'compCount',   (SELECT COUNT(*) FROM comp_sale),
    'compCogs',    (SELECT COALESCE(SUM(cogs), 0) FROM comp_sale)
                   + (SELECT COALESCE(SUM(cogs_reversal), 0) FROM comp_cancel),
    -- [A2] revenue/COGS by table + by player (reporting-only; reconcile to `revenue`/`cogs`).
    'byTable',     (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'tableRef', ref, 'name', name, 'revenue', revenue, 'cogs', cogs, 'count', cnt)
                       ORDER BY revenue DESC), '[]'::jsonb) FROM by_table),
    'byPlayer',    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'playerRef', ref, 'name', name, 'revenue', revenue, 'cogs', cogs, 'count', cnt)
                       ORDER BY revenue DESC), '[]'::jsonb) FROM by_player)
  ) INTO v_result;

  RETURN v_result;
END;
$function$
;

REVOKE ALL ON FUNCTION floor_private.fnb_source_immutable_v1(),floor_private.fnb_source_setting_guard_v1(),
 floor_private.capture_fnb_order_source_v1(),floor_private.fnb_recognition_facts_v1(uuid[],timestamptz,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.fnb_get_source_attribution_v1(uuid,timestamptz,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fnb_get_source_attribution_v1(uuid,timestamptz,timestamptz) TO authenticated,service_role;
COMMIT;
