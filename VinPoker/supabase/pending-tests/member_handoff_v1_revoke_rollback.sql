-- Recovery preparation only: preserve customer notes and immutable events.
-- Exact reviewed production authorization required before execution.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.create_member_handoff_v1(uuid,uuid,uuid,text,text,text),
 public.transition_member_handoff_v1(uuid,uuid,uuid,uuid,integer,text),
 public.list_member_handoffs_v1(uuid,uuid,jsonb),
 public.get_member_handoff_request_v1(uuid,uuid,uuid) FROM authenticated;
COMMIT;
