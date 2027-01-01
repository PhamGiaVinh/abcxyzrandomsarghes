-- One representative per Telegram peer and channel, using only 1-based positions in the exact daily snapshots.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_period_before_food(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; totals jsonb;
BEGIN
 result:=public.assistant_period_before_served(p_club,p_day,p_period);
 IF result#>>'{metrics,contacts}' IS NULL THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,s.revision,d.report->'activity' a,d.report->'privateLookups' p,
     (d.report->>'start')::timestamptz lo,(d.report->>'endExclusive')::timestamptz hi
   FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club AND d.business_day=s.day AND d.revision=s.revision
 ), support_keys AS (
   SELECT day,revision,lo,hi,k.kind,x.k,x.pos FROM days
   CROSS JOIN (VALUES ('answers'),('offers'),('clarifications'),('decisions')) k(kind)
   CROSS JOIN LATERAL jsonb_array_elements_text(a->k.kind) WITH ORDINALITY x(k,pos)
 ), lookup_keys AS (
   SELECT day,revision,lo,hi,k.kind,x.id::uuid AS id,x.pos FROM days CROSS JOIN (VALUES ('ticket'),('food'),('journey')) k(kind)
   CROSS JOIN LATERAL jsonb_array_elements_text(p->k.kind) WITH ORDINALITY x(id,pos)
 ), support AS (
   SELECT r.chat_id,r.event_key,jsonb_build_object('day',k.day,'revision',k.revision,'kind',k.kind,'position',k.pos) AS ref FROM support_keys k JOIN public.assistant_replies r ON r.event_key=k.k
   WHERE r.club_id=p_club AND r.state='accepted' AND r.message_id>0 AND r.chat_id>0
    AND r.queued_at>=k.lo AND r.queued_at<k.hi AND r.finished_at<k.hi
 ), lookups AS (
   SELECT k.day,k.kind,k.id,l.chat,jsonb_build_object('day',k.day,'revision',k.revision,'kind',k.kind,'position',k.pos) AS ref FROM lookup_keys k
   JOIN public.assistant_lookup_receipts r ON r.id=k.id AND r.kind=k.kind
   JOIN public.assistant_links l ON l.id=r.binding AND l.club_id=r.club_id AND l.bot=r.bot
   WHERE r.club_id=p_club AND l.chat>0 AND r.recorded_at>=k.lo AND r.recorded_at<k.hi
 ), peers AS (
   SELECT count(*) AS total,count(*) FILTER(WHERE chat IS NULL) AS support_only,
    count(*) FILTER(WHERE chat_id IS NULL) AS lookup_only,count(*) FILTER(WHERE chat IS NOT NULL AND chat_id IS NOT NULL) AS shared,
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object('support',s.ref,'lookup',l.ref))
      ORDER BY s.ref,l.ref) AS refs
   FROM (SELECT DISTINCT ON (chat_id) chat_id,ref FROM support ORDER BY chat_id,ref->>'day',event_key) s
   FULL JOIN (SELECT DISTINCT ON (chat) chat,ref FROM lookups ORDER BY chat,ref->>'day',id) l ON l.chat=s.chat_id
 )
 SELECT jsonb_build_object('total',total,'supportOnly',support_only,'lookupOnly',lookup_only,'both',shared,
   'days',n.days,'ticket',n.ticket,'food',n.food,'journey',n.journey,'refs',refs)
 INTO totals FROM peers CROSS JOIN (
   SELECT count(DISTINCT day) days,count(*) FILTER(WHERE kind='ticket') ticket,
     count(*) FILTER(WHERE kind='food') food,count(*) FILTER(WHERE kind='journey') journey
   FROM lookups HAVING count(*)>0 AND count(DISTINCT id)=(SELECT count(*) FROM lookup_keys)
 ) n WHERE support_only+shared<=(result#>>'{metrics,contacts}')::bigint
 AND (SELECT count(DISTINCT event_key) FROM support)=(SELECT count(*) FROM support_keys)
 AND (SELECT count(*) FROM days WHERE a ?& ARRAY['answers','offers','clarifications','decisions'])
   =jsonb_array_length(result->'sources');
 IF totals IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('served',totals-'refs','servedSources',totals->'refs');
END $$;
REVOKE ALL ON FUNCTION public.assistant_period_before_food(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
