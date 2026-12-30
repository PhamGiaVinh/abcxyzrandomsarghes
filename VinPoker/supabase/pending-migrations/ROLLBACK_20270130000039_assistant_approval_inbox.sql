-- Stop shared reads without touching proposals, approvals or publications.
REVOKE ALL ON FUNCTION public.assistant_approval_inbox(uuid) FROM PUBLIC,anon,authenticated,service_role;
