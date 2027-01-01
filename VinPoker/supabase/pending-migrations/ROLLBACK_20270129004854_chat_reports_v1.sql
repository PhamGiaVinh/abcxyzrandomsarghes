-- Disable the report UI first. Preserve reports in place privately for review.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
REVOKE ALL ON FUNCTION public.report_chat_message_v1(uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
DROP FUNCTION public.report_chat_message_v1(uuid,text,uuid,uuid,text);
REVOKE INSERT(space,thread,message,reason) ON public.chat_reports_v1 FROM authenticated;
DROP POLICY report_own_v1 ON public.chat_reports_v1;
DROP TRIGGER resolve_chat_report_v1 ON public.chat_reports_v1;
DROP FUNCTION private.chat_report_source_v1();
ALTER TABLE public.chat_reports_v1 SET SCHEMA private;
ALTER TABLE private.chat_reports_v1 RENAME TO chat_reports_retired_4854;
COMMIT;
