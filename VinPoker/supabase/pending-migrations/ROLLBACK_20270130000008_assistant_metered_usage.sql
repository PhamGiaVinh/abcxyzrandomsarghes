-- Stop new model requests first. Drain and reconcile in-flight calls. Preserve evidence.
BEGIN;
DROP FUNCTION public.assistant_cost_report(uuid,date);
ALTER FUNCTION public.assistant_cost_report_before_usage(uuid,date) RENAME TO assistant_cost_report;
GRANT EXECUTE ON FUNCTION public.assistant_cost_report(uuid,date) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint),
 public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint) FROM service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
