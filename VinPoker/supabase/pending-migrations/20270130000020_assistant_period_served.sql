-- Count peers across exact daily revisions, never add daily distinct counts.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_served;
REVOKE ALL ON FUNCTION public.assistant_period_before_served(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; totals jsonb;
BEGIN
 result:=public.assistant_period_before_served(p_club,p_day,p_period);
 IF result#>>'{metrics,contacts}' IS NULL THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,d.report->'activity' a,d.report->'privateLookups' p,
     (d.report->>'start')::timestamptz lo,(d.report->>'endExclusive')::timestamptz hi
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
 ), support_keys AS (
   SELECT lo,hi,x.k FROM days CROSS JOIN LATERAL jsonb_array_elements_text(
     (a->'answers')||(a->'offers')||(a->'clarifications')||(a->'decisions')) x(k)
 ), lookup_keys AS (
   SELECT day,lo,hi,k.kind,x.id::uuid AS id FROM days CROSS JOIN (VALUES ('ticket'),('food'),('journey')) k(kind)
   CROSS JOIN LATERAL jsonb_array_elements_text(p->k.kind) x(id)
 ), support AS (
   SELECT r.chat_id,r.event_key FROM support_keys k JOIN public.assistant_replies r ON r.event_key=k.k
   WHERE r.club_id=p_club AND r.state='accepted' AND r.message_id>0 AND r.chat_id>0
    AND r.queued_at>=k.lo AND r.queued_at<k.hi AND r.finished_at<k.hi
 ), lookups AS (
   SELECT k.day,k.kind,k.id,l.chat FROM lookup_keys k
   JOIN public.assistant_lookup_receipts r ON r.id=k.id AND r.kind=k.kind
   JOIN public.assistant_links l ON l.id=r.binding AND l.club_id=r.club_id AND l.bot=r.bot
   WHERE r.club_id=p_club AND l.chat>0 AND r.recorded_at>=k.lo AND r.recorded_at<k.hi
 ), peers AS (
   SELECT count(*) AS total,count(*) FILTER(WHERE chat IS NULL) AS support_only,
    count(*) FILTER(WHERE chat_id IS NULL) AS lookup_only,count(*) FILTER(WHERE chat IS NOT NULL AND chat_id IS NOT NULL) AS shared
   FROM (SELECT DISTINCT chat_id FROM support) s FULL JOIN (SELECT DISTINCT chat FROM lookups) l ON l.chat=s.chat_id
 )
 SELECT jsonb_build_object('total',total,'supportOnly',support_only,'lookupOnly',lookup_only,'both',shared,
   'days',n.days,'ticket',n.ticket,'food',n.food,'journey',n.journey)
 INTO totals FROM peers CROSS JOIN (
   SELECT count(DISTINCT day) days,count(*) FILTER(WHERE kind='ticket') ticket,
     count(*) FILTER(WHERE kind='food') food,count(*) FILTER(WHERE kind='journey') journey
   FROM lookups HAVING count(*)>0 AND count(DISTINCT id)=(SELECT count(*) FROM lookup_keys)
 ) n WHERE support_only+shared<=(result#>>'{metrics,contacts}')::bigint
 AND (SELECT count(DISTINCT event_key) FROM support)=(SELECT count(*) FROM support_keys)
 AND (SELECT count(*) FROM days WHERE a ?& ARRAY['answers','offers','clarifications','decisions'])
   =jsonb_array_length(result->'sources');
 IF totals IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('served',totals);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
COMMIT;
