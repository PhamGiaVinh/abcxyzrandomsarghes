-- Read-only table evidence. Preserve the owner gate and existing ACL.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_tour_table_hours(uuid,date,integer,uuid)'::regprocedure)
     IS DISTINCT FROM 'dfeab6078b42ec0f7bfa51d64bfb5686886860c9fd544ca65c4f595d61d8a0c3'
 THEN RAISE EXCEPTION 'table hours reader drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_tour_table_hours(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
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
 IF lo IS NULL OR hi IS NULL OR NOT isfinite(lo) OR NOT isfinite(hi) OR hi<=lo OR hi>statement_timestamp()
 THEN RAISE no_data_found; END IF;

 WITH sessions AS (
   SELECT s.id,s.game_table_id,s.opened_at,s.closed_at,
     greatest(s.opened_at,lo) AS starts,least(s.closed_at,hi) AS ends
   FROM public.table_sessions s
   WHERE s.club_id=p_club AND s.session_type='tournament' AND s.tournament_id=p_tour
     AND s.opened_at<hi AND (s.closed_at IS NULL OR s.closed_at>lo)
 ), checked AS (
   SELECT s.id,s.starts,parts.ids,parts.covered,
     (extract(epoch FROM s.ends-s.starts)*1000000)::bigint AS duration,
     CASE WHEN s.closed_at IS NULL OR s.closed_at>statement_timestamp() THEN 'open'
       WHEN s.ends<=s.starts OR NOT isfinite(s.opened_at) OR NOT EXISTS(
         SELECT FROM public.game_tables g WHERE g.id=s.game_table_id AND g.club_id=p_club)
       OR EXISTS(SELECT FROM public.table_sessions other WHERE other.game_table_id=s.game_table_id
         AND other.id<>s.id AND other.opened_at<s.ends AND (other.closed_at IS NULL OR other.closed_at>s.starts))
       OR parts.valid IS NOT TRUE THEN 'conflict' END AS reason
   FROM sessions s
   CROSS JOIN LATERAL (
     SELECT coalesce(jsonb_agg(x.id ORDER BY x.assigned_at,x.id),'[]'::jsonb) ids,
       coalesce(sum(extract(epoch FROM least(x.released_at,s.ends)-greatest(x.assigned_at,s.starts))*1000000),0) covered,
       count(*)=count(*) FILTER(WHERE x.table_session_id=s.id AND x.table_id=s.game_table_id
         AND x.club_id=p_club AND x.status='completed' AND x.assigned_at<x.released_at
         AND x.assigned_at>=s.opened_at AND x.released_at<=s.closed_at
         AND a.status='checked_out' AND a.check_in_time<=x.assigned_at AND a.check_out_time>=x.released_at
         AND a.check_out_time<=statement_timestamp() AND d.id IS NOT NULL
         AND NOT EXISTS(SELECT FROM public.dealer_assignment_corrections c WHERE a.id=ANY(c.affected_attendance_ids))
         AND NOT EXISTS(SELECT FROM public.dealer_assignments y
           WHERE y.id<>x.id AND (y.table_id=x.table_id OR y.dealer_id=x.dealer_id OR y.attendance_id=x.attendance_id)
             AND y.assigned_at<least(x.released_at,s.ends)
             AND (y.released_at IS NULL OR y.released_at>greatest(x.assigned_at,s.starts)))) AS valid
     FROM public.dealer_assignments x
     LEFT JOIN public.dealer_attendance a ON a.id=x.attendance_id AND a.dealer_id=x.dealer_id
     LEFT JOIN public.dealers d ON d.id=a.dealer_id AND d.club_id=p_club
     WHERE (x.table_session_id=s.id OR x.table_id=s.game_table_id)
       AND x.assigned_at<s.ends AND (x.released_at IS NULL OR x.released_at>s.starts)
   ) parts
 )
 SELECT jsonb_build_object('club',p_club,'day',p_day,'revision',p_revision,'tour',p_tour,'asOf',statement_timestamp(),
   'openUs',CASE WHEN count(reason)=0 THEN sum(duration) END,
   'coveredUs',CASE WHEN count(reason)=0 THEN sum(covered) END,
   'sessions',coalesce(jsonb_agg(jsonb_build_object('session',id,'openUs',duration,'coveredUs',covered,
       'assignments',ids) ORDER BY starts,id) FILTER(WHERE reason IS NULL),'[]'::jsonb),
   'pending',coalesce(jsonb_agg(jsonb_build_object('session',id,'reason',reason)
       ORDER BY starts,id) FILTER(WHERE reason IS NOT NULL),'[]'::jsonb))
 INTO result FROM checked;
 RETURN result;
END $$;
COMMIT;
