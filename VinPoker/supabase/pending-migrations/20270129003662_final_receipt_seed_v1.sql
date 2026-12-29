-- HOLD. Apply before deploying the receipt reader. No direct table grants.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
CREATE FUNCTION public.final_receipt_seed_v1(p_receipt_id uuid, p_tournament_id uuid, p_player_id uuid)
RETURNS bigint LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=''
BEGIN ATOMIC
  SELECT m.seed_stack::bigint
  FROM public.seat_draw_receipts r
  JOIN public.multi_day_final_seatings_v1 m
    ON m.entry_id=r.entry_id AND m.player_id=r.player_id AND m.final_tournament_id=r.tournament_id
  JOIN public.tournaments t ON t.id=r.tournament_id AND t.phase='final'
  WHERE r.id=p_receipt_id AND r.tournament_id=p_tournament_id AND r.player_id=p_player_id
    AND r.registration_id IS NULL AND m.seed_stack>0;
END;
ALTER FUNCTION public.final_receipt_seed_v1(uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.final_receipt_seed_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.final_receipt_seed_v1(uuid,uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
