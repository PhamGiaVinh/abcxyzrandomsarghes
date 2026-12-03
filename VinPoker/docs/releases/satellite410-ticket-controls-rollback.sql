-- CRITICAL410 API rollback only after owner-approved UI revert/disable.
-- Keep private ticket-control success/alias/rejection rows, RLS and frozen trigger.
-- Preserve canonical receipts/registrations/entries, all tickets and source/target money history.
-- A new forward migration is required to restore APIs over the retained receipt table.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_satellite_verify_ticket_v1(uuid,uuid,uuid)','188cb7e11f8ba41828af60e3839c95c6'),('public.op_tournament_get_issued_tickets_v1(uuid,uuid,uuid)','2112d6711cad92acdbd2982309012194'),('public.op_satellite_get_bearer_choices_v1(uuid,text,uuid,uuid)','10c516c76c01612024ecb1a34855cc76'),('public.op_satellite_redeem_ticket_v1(uuid,jsonb,uuid,uuid,uuid)','c6a81b03fc06d311a6fde30fae334d48'),('public.op_satellite_get_redemption_receipt_v1(jsonb,uuid,uuid,uuid)','30871abfa146d5ad3b7563b5607cab70'),('online_tournament_private.ticket_control_payload_v1(jsonb)','39167337be39b9a09075e2890ab33251'),('online_tournament_private.ticket_control_actor_v1(uuid,uuid,uuid)','9f8995dabc69776b1bdb2a9218b4ce58'),('online_tournament_private.ticket_control_proof_v1(uuid,uuid,uuid,jsonb)','d2e40813cbfe35ea1620b3b300c8b7ec'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament410_rollback_source_drift';END IF;END LOOP;END $pins$;
DROP FUNCTION public.op_satellite_verify_ticket_v1(uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_get_issued_tickets_v1(uuid,uuid,uuid);
DROP FUNCTION public.op_satellite_get_bearer_choices_v1(uuid,text,uuid,uuid);
DROP FUNCTION public.op_satellite_redeem_ticket_v1(uuid,jsonb,uuid,uuid,uuid);
DROP FUNCTION public.op_satellite_get_redemption_receipt_v1(jsonb,uuid,uuid,uuid);
DROP FUNCTION online_tournament_private.ticket_control_payload_v1(jsonb);
DROP FUNCTION online_tournament_private.ticket_control_actor_v1(uuid,uuid,uuid);
DROP FUNCTION online_tournament_private.ticket_control_proof_v1(uuid,uuid,uuid,jsonb);
COMMIT;
