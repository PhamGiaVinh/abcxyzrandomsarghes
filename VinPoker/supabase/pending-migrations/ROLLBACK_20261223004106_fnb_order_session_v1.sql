-- Restore the previous clients first. Preserve all immutable receipts.
BEGIN;
REVOKE ALL ON FUNCTION public.fnb_session_guest_create_order(text,smallint,text,text,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.fnb_order_sessions_v1(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
