-- HOLD only: retire these additive endpoints, keep shared config + immutable
-- revision history. No payment/order/stock changes, no destructive rollback.
BEGIN;
REVOKE ALL ON FUNCTION public.fnb_get_print_config_v1(uuid,text,uuid),public.fnb_save_print_config_v1(uuid,text,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
