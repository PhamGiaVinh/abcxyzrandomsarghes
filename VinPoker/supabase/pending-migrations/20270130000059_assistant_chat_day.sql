-- Only new revisions can prove the chat grouping. Use the smallest case UUID
-- as a local representative, never persist Telegram chat IDs in the report.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_chat_day;
CREATE FUNCTION public.assistant_snapshot_chat_day() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb:=NEW.report-'chatDay'; mapping jsonb; actual jsonb; expected jsonb; n bigint;
BEGIN
 NEW.report:=r;
 IF jsonb_typeof(r->'intakeUsage') IS DISTINCT FROM 'object' THEN RETURN NEW; END IF;
 SELECT count(*) INTO n FROM jsonb_object_keys(r->'intakeUsage');
 IF n=0 OR jsonb_typeof(r->'standaloneCases') IS DISTINCT FROM 'object'
   OR n<>(SELECT count(*) FROM jsonb_object_keys(r->'standaloneCases')) THEN RETURN NEW; END IF;
 WITH openings AS (
   SELECT i.case_id,k.key AS id,p.chat_id,split_part(p.event_key,':',1) AS bot
   FROM jsonb_each(r->'intakeUsage') k
   JOIN public.assistant_request_intake i ON i.case_id=k.key::uuid AND i.event_key=k.value->>'source'
   JOIN public.assistant_replies p ON p.event_key=i.event_key
   WHERE i.usage_observed AND p.club_id=NEW.club_id AND p.chat_id>0
     AND p.event_key=r->'standaloneCases'->k.key->>'source'
     AND p.queued_at>=(r->>'start')::timestamptz AND p.queued_at<(r->>'endExclusive')::timestamptz
 ), grouped AS (
   SELECT id,min(id) OVER(PARTITION BY bot,chat_id) AS representative FROM openings
 ), linked AS (
   SELECT t.event_key,t.parent_key,o.id,
     p.club_id=NEW.club_id AND p.chat_id=o.chat_id AND split_part(t.event_key,':',1)=o.bot AS consistent
   FROM openings o JOIN public.assistant_direct_turns t ON t.case_id=o.case_id
   JOIN public.assistant_replies p ON p.event_key=t.event_key
   WHERE p.queued_at<(r->>'endExclusive')::timestamptz
 )
 SELECT (SELECT jsonb_object_agg(id,representative) FROM grouped HAVING count(*)=n),
   (SELECT coalesce(jsonb_object_agg(event_key,jsonb_build_array(id,parent_key)),'{}')
      FROM linked HAVING count(*) FILTER(WHERE consistent IS NOT TRUE)=0)
 INTO mapping,actual;
 SELECT coalesce(jsonb_object_agg(key,jsonb_build_array(value->>'case',value->>'parent')),'{}')
 INTO expected FROM jsonb_each(r->'directTurns');
 IF mapping IS NOT NULL AND actual=expected THEN
   NEW.report:=r||jsonb_build_object('chatDay',jsonb_build_object('roots',mapping,
      'turns',(SELECT count(*) FROM jsonb_object_keys(actual))));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_chat_day() FROM PUBLIC,anon,authenticated,service_role;
-- Alphabetical BEFORE trigger order puts this after the usage and direct-turn captures.
CREATE TRIGGER assistant_capture_webhook_intake_usage_z_chat BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_chat_day();

CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_chat_day(r); roots jsonb:=r#>'{chatDay,roots}'; chats bigint;
 turns bigint:=coalesce((q#>>'{directTurns,turns}')::bigint,0);
BEGIN
 IF jsonb_typeof(roots) IS DISTINCT FROM 'object' OR q->'intakeUsage' IS NULL
   OR (r ? 'directTurns' AND NOT q ? 'directTurns')
   OR r#>'{chatDay,turns}' IS DISTINCT FROM to_jsonb(turns) THEN RETURN q; END IF;
 SELECT count(DISTINCT value) INTO chats FROM jsonb_each_text(roots)
 HAVING count(*)=(q->>'intakeTotal')::bigint AND bool_and((
   roots->>value=value AND r->'intakeUsage' ? key AND
   split_part(r->'intakeUsage'->key->>'source',':',1)=split_part(r->'intakeUsage'->value->>'source',':',1)
 ) IS TRUE);
 IF chats>0 THEN
   RETURN q||jsonb_build_object('conversations',jsonb_build_object('count',chats,'turns',turns));
 END IF;
 RETURN q;
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
