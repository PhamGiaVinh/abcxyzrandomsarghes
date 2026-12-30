-- Pause new actions. Keep version history, native tournaments and receipts available for reconciliation.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_propose_agenda(uuid,integer,uuid,jsonb,timestamptz),
 public.assistant_decide_agenda(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
