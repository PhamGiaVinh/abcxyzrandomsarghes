-- Rollback: drop the capture trigger only. Keep historical support reports intact.
BEGIN;
CREATE FUNCTION public.assistant_capture_model_costs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE calls jsonb;
BEGIN
 -- Use the same assigned business day as budget enforcement and cost reporting.
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'request',request_id,'dept',dept,'model',model,
   'reserved',reserved::text,'actual',actual::text
 ) ORDER BY request_id),'[]'::jsonb) INTO calls
 FROM public.assistant_model_calls
 WHERE club_id=NEW.club_id AND business_day=NEW.business_day;
 NEW.report:=NEW.report||jsonb_build_object('modelCosts',jsonb_build_object(
  'currency','USD','unit','micros','calls',calls));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_model_costs() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_model_costs BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_capture_model_costs();
COMMIT;
