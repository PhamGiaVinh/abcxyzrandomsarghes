-- Restore assistant_snapshot_activity from 14 and assistant_owner_claim from 125 on rollback.
-- Retain frozen reports. Only replies queued in the operating day enter this partition.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_snapshot_activity() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; activity jsonb; delivery jsonb;
BEGIN
 -- One representative event per private Telegram peer, without exposing chat IDs.
 WITH events AS (
 SELECT event_key, row_number() OVER(PARTITION BY chat_id ORDER BY queued_at,event_key) AS ordinal,
 CASE WHEN state='suppressed' AND finished_at<hi THEN 'suppressed'
 WHEN state='unknown' AND finished_at<hi THEN 'unknown'
 WHEN claimed_at<hi THEN 'pending'
 WHEN state='queued' OR claimed_at>=hi OR (state='suppressed' AND finished_at>=hi) THEN 'queued'
 ELSE 'unknown' END AS stage,
 CASE WHEN state<>'accepted' OR finished_at IS NULL OR finished_at>=hi THEN 'unconfirmed'
 WHEN support_outcome IS NOT NULL THEN 'decisions'
 WHEN needs_staff THEN 'offers'
 WHEN clarification IS NOT NULL THEN 'clarifications'
 ELSE 'answers' END AS kind
 FROM public.assistant_replies WHERE club_id=NEW.club_id AND queued_at>=lo AND queued_at<hi
 )
 SELECT jsonb_build_object(
 'contacts',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE ordinal=1),'[]'),
 'answers',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='answers'),'[]'),
 'offers',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='offers'),'[]'),
 'clarifications',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='clarifications'),'[]'),
 'decisions',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='decisions'),'[]'),
 'unconfirmed',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE kind='unconfirmed'),'[]'))
 ,jsonb_build_object(
   'sources',coalesce(jsonb_object_agg(event_key,stage) FILTER(WHERE kind='unconfirmed'),'{}'),
   'counts',jsonb_build_object(
     'total',count(*) FILTER(WHERE kind='unconfirmed'),
     'queued',count(*) FILTER(WHERE kind='unconfirmed' AND stage='queued'),
     'pending',count(*) FILTER(WHERE kind='unconfirmed' AND stage='pending'),
     'unknown',count(*) FILTER(WHERE kind='unconfirmed' AND stage='unknown'),
     'suppressed',count(*) FILTER(WHERE kind='unconfirmed' AND stage='suppressed')))
 INTO activity,delivery FROM events;
 NEW.report:=NEW.report||jsonb_build_object('activity',activity,'replyDelivery',delivery);
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb; amounts jsonb; ratings jsonb; samples bigint; score numeric; delivery jsonb;
BEGIN
 job:=public.assistant_claim_before_bundles(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{bundles,counts}',public.assistant_digest_model_costs(report->'modelCosts'),report#>'{feedback,ratings}',report#>'{replyDelivery,counts}'
 INTO STRICT counts,amounts,ratings,delivery FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF counts IS NOT NULL THEN job:=job||jsonb_build_object('bundles',counts); END IF;
 IF amounts IS NOT NULL THEN job:=job||jsonb_build_object('modelCosts',amounts); END IF;
 IF jsonb_typeof(ratings)='object' THEN
   SELECT count(*),round(avg(CASE WHEN value IN ('1','2','3','4','5') THEN value::numeric END),2)
   INTO samples,score FROM jsonb_each_text(ratings);
   IF samples=(SELECT count(*) FROM jsonb_each(ratings) WHERE jsonb_typeof(value)='number' AND value::text IN ('1','2','3','4','5'))
      AND (job->'csat') IS NOT DISTINCT FROM coalesce(to_jsonb(score),'null'::jsonb)
   THEN job:=job||jsonb_build_object('ratingCount',samples); END IF;
 END IF;
 IF delivery IS NOT NULL THEN job:=job||jsonb_build_object('replyDelivery',delivery); END IF;
 RETURN job;
END $$;
COMMIT;
