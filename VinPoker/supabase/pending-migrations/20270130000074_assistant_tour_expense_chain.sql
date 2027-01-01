-- Only the direct ancestors of a paid adjustment. No cross-period sum or wage attribution.
BEGIN;
CREATE FUNCTION public.assistant_tour_expense_chain(p_club uuid,p_day date,p_revision integer,p_tour uuid,p_correction uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE first_receipt jsonb; lo timestamptz; result jsonb;
BEGIN
 -- 073 applies the current owner lock and checks the day, tournament and correction.
 first_receipt:=public.assistant_tour_prior_expense(p_club,p_day,p_revision,p_tour,p_correction);
 SELECT (report->>'start')::timestamptz INTO STRICT lo FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 WITH RECURSIVE lineage AS (
   SELECT p_correction AS child,e.id,e.adjusts_id,e.category,e.amount_vnd,e.incurred_at,e.payment_status,
     ARRAY[p_correction,e.id] AS path
   FROM public.club_expenses e
   WHERE e.id=(first_receipt->>'id')::uuid AND e.club_id=p_club AND e.tournament_id=p_tour
     AND e.series_id IS NULL AND e.incurred_at<lo
   UNION ALL
   SELECT l.id,e.id,e.adjusts_id,e.category,e.amount_vnd,e.incurred_at,e.payment_status,l.path||e.id
   FROM lineage l JOIN public.club_expenses e ON e.id=l.adjusts_id
   WHERE e.club_id=p_club AND e.tournament_id=p_tour AND e.series_id IS NULL
     AND e.incurred_at<lo AND NOT e.id=ANY(l.path)
 )
 SELECT jsonb_agg(jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,
     'correction',child,'id',id,'adjusts',adjusts_id,'category',category,'paid',payment_status='paid',
     'at',incurred_at,'amount',amount_vnd) ORDER BY cardinality(path))
 INTO STRICT result FROM lineage HAVING bool_or(adjusts_id IS NULL);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
