-- Live, read-only journal scoped by a frozen owner report. No allocation or P&L.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_tour_expenses(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT (s.report->>'start')::timestamptz,(s.report->>'endExclusive')::timestamptz INTO STRICT lo,hi
 FROM public.assistant_owner_support_days s
 JOIN public.tournaments t ON t.club_id=s.club_id AND t.id=p_tour AND t.deleted_at IS NULL
 WHERE s.club_id=p_club AND s.business_day=p_day AND s.revision=p_revision
   AND EXISTS(SELECT FROM jsonb_each_text(s.report#>'{registrations,botTours}') b
     WHERE b.value=t.id::text AND (s.report#>'{registrations,bot}') ? b.key);
 IF lo IS NULL OR hi IS NULL OR hi<=lo OR hi>statement_timestamp() THEN RAISE no_data_found; END IF;
 WITH journal AS (
   SELECT e.id,e.category,e.amount_vnd,e.payment_status='paid' AS paid,e.incurred_at,e.adjusts_id,
     e.adjusts_id IS NULL OR EXISTS(SELECT FROM public.club_expenses prior
       WHERE prior.id=e.adjusts_id AND prior.club_id=p_club AND prior.tournament_id=p_tour
         AND prior.series_id IS NULL AND prior.id<>e.id) AS scoped
   FROM public.club_expenses e
   WHERE e.club_id=p_club AND e.tournament_id=p_tour AND e.series_id IS NULL
     AND e.incurred_at>=lo AND e.incurred_at<hi
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,'asOf',statement_timestamp(),
   'paid',CASE WHEN count(*)>0 THEN coalesce(sum(amount_vnd) FILTER(WHERE paid),0) END,
   'unpaid',CASE WHEN count(*)>0 THEN coalesce(sum(amount_vnd) FILTER(WHERE NOT paid),0) END,
   'rows',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',id,'category',category,
     'amount',amount_vnd,'paid',paid,'at',incurred_at,'adjusts',adjusts_id)) ORDER BY incurred_at,id),'[]'::jsonb))
 INTO result FROM journal HAVING count(*)=0 OR bool_and(scoped);
 IF result IS NULL THEN RAISE no_data_found; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expenses(uuid,date,integer,uuid) TO authenticated;
COMMIT;
