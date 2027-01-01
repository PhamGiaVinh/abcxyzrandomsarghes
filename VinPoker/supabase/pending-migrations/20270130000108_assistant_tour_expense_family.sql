-- Read-only reconciliation through the selected business day. Never post a wage or edit the ledger.
BEGIN;
CREATE FUNCTION public.assistant_tour_expense_family(p_club uuid,p_day date,p_revision integer,p_tour uuid,p_correction uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ancestors jsonb; root_id uuid; hi timestamptz; result jsonb;
BEGIN
 -- Reuse the current Owner check, approved club, frozen tour and paid adjustment checks.
 ancestors:=public.assistant_tour_expense_chain(p_club,p_day,p_revision,p_tour,p_correction);
 root_id:=(ancestors#>>'{-1,id}')::uuid;
 SELECT (report->>'endExclusive')::timestamptz INTO STRICT hi
 FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision;
 -- A single parent per receipt makes branches disjoint from a root with no parent.
 WITH RECURSIVE scoped AS MATERIALIZED (
   SELECT id,adjusts_id,category,incurred_at,amount_vnd,payment_status='paid' AS paid
   FROM public.club_expenses WHERE club_id=p_club AND tournament_id=p_tour
     AND series_id IS NULL AND incurred_at<hi
 ), family AS (
   SELECT e.*,0 AS depth,true AS valid FROM scoped e WHERE id=root_id AND adjusts_id IS NULL
   UNION ALL
   SELECT e.*,p.depth+1,e.category=p.category AND (NOT e.paid OR p.paid)
   FROM family p JOIN scoped e ON e.adjusts_id=p.id
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,
   'root',root_id,'correction',p_correction,'asOf',statement_timestamp(),
   'paid',coalesce(sum(amount_vnd) FILTER(WHERE paid),0)::text,
   'unpaid',coalesce(sum(amount_vnd) FILTER(WHERE NOT paid),0)::text,
   'rows',jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'adjusts',adjusts_id,
      'category',category,'at',incurred_at,'amount',amount_vnd,'paid',paid))
      ORDER BY depth,incurred_at,id))
 INTO STRICT result FROM family
 HAVING bool_and(valid) AND bool_or(id=p_correction AND paid);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expense_family(uuid,date,integer,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expense_family(uuid,date,integer,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
