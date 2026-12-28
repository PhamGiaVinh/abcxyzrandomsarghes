-- Club allotments only. Revoke service_role execute to disable.
BEGIN;
CREATE FUNCTION public.assistant_journey_options(p_club uuid,p_bot bigint,p_chat bigint,p_sent bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'label',label,
   'start',extract(epoch FROM starts_at),'price',price) ORDER BY starts_at,id),'[]'::jsonb)
 FROM (SELECT i.*,row_number() OVER(PARTITION BY i.kind ORDER BY i.starts_at,i.id) AS pos
   FROM public.assistant_inventory i WHERE i.club_id=l.club_id
   AND i.starts_at>statement_timestamp() AND i.reserved<i.capacity) available WHERE pos<=8)
 FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND p_sent BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.assistant_journey_options(uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_journey_options(uuid,bigint,bigint,bigint) TO service_role;
COMMIT;
