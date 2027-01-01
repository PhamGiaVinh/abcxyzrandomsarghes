-- Pause both reply workers first. Preserve every attempt and receipt, including unknown.
BEGIN;
DROP FUNCTION public.assistant_claim_reply(uuid,bigint);
DROP FUNCTION public.assistant_claim_staff_reply(uuid,bigint);
ALTER FUNCTION public.assistant_claim_reply_before_recovery(uuid,bigint) RENAME TO assistant_claim_reply;
ALTER FUNCTION public.assistant_claim_staff_reply_before_recovery(uuid,bigint) RENAME TO assistant_claim_staff_reply;
GRANT EXECUTE ON FUNCTION public.assistant_claim_reply(uuid,bigint),
 public.assistant_claim_staff_reply(uuid,bigint) TO service_role;
DROP INDEX public.assistant_reply_inflight;
DROP INDEX public.assistant_staff_inflight;
NOTIFY pgrst, 'reload schema';
COMMIT;
