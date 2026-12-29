-- Disable bookingPersonalReads and drain readers. Retain private receipts for recovery.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.chat_inbox_summary_v2(boolean);
DROP FUNCTION public.booking_support_queue_v2(uuid);
DROP FUNCTION public.booking_unread_counts_v1(uuid);
DROP FUNCTION public.booking_mark_seen_v1(uuid,uuid,uuid,uuid[]);
ALTER TABLE private.booking_seen_v1 RENAME TO booking_seen_v1_retained_4842;
COMMIT;
