-- Owner-gated recovery only. Disable the matching UI consumer before revoking.
-- Preserve immutable request snapshots and committed member identities.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.request_member_card_issuance_v1(uuid,uuid,uuid,text,text,text,text,text),
  public.get_member_card_issuance_v1(uuid,uuid),public.list_member_card_issuances_v1(uuid),public.cancel_member_card_issuance_v1(uuid,uuid,uuid) FROM authenticated;
COMMIT;
