-- Read-only, current schedule context for the reviewer. No change to stored proposals or decisions.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER FUNCTION public.assistant_shift_review_state(uuid,date) RENAME TO assistant_shift_review_before_rest;
REVOKE ALL ON FUNCTION public.assistant_shift_review_before_rest(uuid,date) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_shift_review_state(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE v jsonb; rows_with_rest jsonb;
BEGIN
 v:=public.assistant_shift_review_before_rest(p_club,p_day);
 IF NOT (coalesce((v->>'can_review')::boolean,false) OR coalesce((v->>'can_publish')::boolean,false))
 THEN RETURN v; END IF;

 -- Use the active statuses and half-open intervals checked by assistant_publish_shifts.
 -- Only return elapsed whole minutes, not identifiers or details of other shifts.
 SELECT jsonb_agg(r.item||jsonb_build_object('rest',jsonb_build_object(
   'before',floor(extract(epoch FROM (x.starts-g.prev_end))/60),
   'after',floor(extract(epoch FROM (g.next_start-x.ends))/60),
   'overlap',coalesce(g.conflict,false))) ORDER BY r.ord)
 INTO rows_with_rest
 FROM jsonb_array_elements(v->'roster') WITH ORDINALITY r(item,ord)
 CROSS JOIN LATERAL jsonb_to_record(r.item) x(id uuid,starts timestamptz,ends timestamptz)
 CROSS JOIN LATERAL (
   SELECT max(a.scheduled_end_at) FILTER(WHERE a.scheduled_end_at<=x.starts) AS prev_end,
          min(a.scheduled_start_at) FILTER(WHERE a.scheduled_start_at>=x.ends) AS next_start,
          bool_or(a.scheduled_start_at<x.ends AND a.scheduled_end_at>x.starts) AS conflict
   FROM public.dealer_shift_assignments a
   WHERE a.club_id=p_club AND a.dealer_id=x.id
   AND a.status IN ('draft','published','confirmed','checked_in','closed')
 ) g;
 RETURN jsonb_set(v,'{roster}',rows_with_rest);
END $$;
REVOKE ALL ON FUNCTION public.assistant_shift_review_state(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_shift_review_state(uuid,date) TO authenticated;
COMMIT;
