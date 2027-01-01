-- Read only the previous document cited by a paid adjustment in the authorized day.
-- Deliberately separate from journal totals, wage matching and the frozen digest.
BEGIN;
CREATE FUNCTION public.assistant_tour_prior_expense(p_club uuid,p_day date,p_revision integer,p_tour uuid,p_correction uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE journal jsonb; result jsonb;
BEGIN
 -- Reuse owner lock, approved club, frozen tour membership and closed-day checks.
 journal:=public.assistant_tour_expenses(p_club,p_day,p_revision,p_tour);
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,
     'correction',x.id,'id',e.id,'category',e.category,'paid',e.payment_status='paid',
     'at',e.incurred_at,'amount',e.amount_vnd)
 INTO STRICT result
 FROM jsonb_to_recordset(journal->'rows') AS x(id uuid,paid boolean,adjusts uuid)
 JOIN public.club_expenses e ON e.id=x.adjusts AND e.club_id=p_club AND e.tournament_id=p_tour
   AND e.series_id IS NULL
 JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=p_day AND d.revision=p_revision
 WHERE x.id=p_correction AND x.paid AND e.incurred_at<(d.report->>'start')::timestamptz;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_prior_expense(uuid,date,integer,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_prior_expense(uuid,date,integer,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
