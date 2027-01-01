-- CLI scaffold20261201184506, checked forward387. CRITICAL current Floor read authority.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR
 (SELECT md5(replace(prosrc,E'\r','')) FROM pg_proc WHERE oid='public.cashier_floor_refunds_v1(uuid)'::regprocedure) IS DISTINCT FROM '101bfcdac1525fc5e788a93cd3a6ae21'
 THEN RAISE EXCEPTION 'floor_refund387_catalog_drift'; END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.cashier_floor_refunds_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid:=auth.uid(); v_club uuid; v_rows jsonb;
BEGIN
  SELECT club_id INTO v_club FROM public.tournaments WHERE id=p_tournament_id;
  IF v_actor IS NULL OR v_club IS NULL OR NOT public.is_club_floor(v_actor,v_club) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO v_rows FROM (
    SELECT f.id,f.registration_id,f.amount,f.status,f.reason,f.requested_at,
      r.reference_code,coalesce(cm.full_name,p.display_name,'Người chơi') AS player_name
    FROM public.cashier_refund_requests f
    JOIN public.tournament_registrations r ON r.id=f.registration_id AND r.club_id=f.club_id AND r.tournament_id=f.tournament_id
    LEFT JOIN public.profiles p ON p.user_id=r.player_id
    LEFT JOIN LATERAL (SELECT full_name FROM public.club_members m
      WHERE m.club_id=v_club AND m.player_user_id=r.player_id
      ORDER BY m.updated_at DESC,m.id LIMIT 1) cm ON true
    WHERE f.club_id=v_club AND f.tournament_id=p_tournament_id AND f.status IN ('requested','floor_cleared')
    ORDER BY f.requested_at,f.id LIMIT 100
  ) x;
  -- The aggregate may have waited after the initial valid role check.
  IF NOT public.is_club_floor(v_actor,v_club) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  RETURN jsonb_build_object('ok',true,'actor_id',v_actor,'club_id',v_club,'tournament_id',p_tournament_id,'rows',v_rows);
END $$;
REVOKE ALL ON FUNCTION public.cashier_floor_refunds_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_floor_refunds_v1(uuid) TO authenticated;

COMMIT;
