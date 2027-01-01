-- After 100 and 105. Roll back both functions in one transaction by
-- restoring the definitions from 100 with CREATE OR REPLACE, using the
-- post-105 name assistant_claim_before_seat_counts for the claim function.
-- Leave existing snapshots, usage receipts and internal grants intact.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_snapshot_service_usage() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 -- The same account may use both services and board more than once.
 -- The first verified order of each kind is its source for that account.
 WITH visits AS (
   SELECT u.order_id,u.kind,u.journey,u.used_at,
     row_number() OVER (PARTITION BY l.actor ORDER BY u.used_at,u.order_id) AS position,
     row_number() OVER (PARTITION BY l.actor,u.kind ORDER BY u.used_at,u.order_id) AS kind_position
   FROM public.assistant_service_usage u
   JOIN public.assistant_journeys j ON j.id=u.journey
   JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=u.club_id
   WHERE u.club_id=NEW.club_id
     AND u.used_at >= (NEW.report->>'start')::timestamptz
     AND u.used_at < (NEW.report->>'endExclusive')::timestamptz
 )
 SELECT jsonb_build_object(
   'accounts',count(*) FILTER(WHERE position=1),
   'rooms',count(*) FILTER(WHERE kind='room'),
   'rides',count(*) FILTER(WHERE kind='ride'),
   'bothServices',count(*) FILTER(WHERE position>1 AND kind_position=1),
   'roomAccounts',count(*) FILTER(WHERE kind='room' AND kind_position=1),
   'rideAccounts',count(*) FILTER(WHERE kind='ride' AND kind_position=1),
   'orders',coalesce(jsonb_agg(jsonb_build_object('id',order_id,'kind',kind,'journey',journey,
     'used',used_at,'first',position=1,'firstOfKind',kind_position=1)
     ORDER BY used_at,order_id),'[]'::jsonb))
 INTO summary FROM visits;
 NEW.report:=NEW.report||jsonb_build_object('serviceUsage',summary);
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_claim_before_seat_counts(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb; counts jsonb;
BEGIN
 job:=public.assistant_claim_before_usage(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'serviceUsage' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 counts:=jsonb_build_object('rooms',summary->'rooms','rides',summary->'rides','accounts',summary->'accounts');
 IF summary ?& ARRAY['roomAccounts','rideAccounts','bothServices'] THEN
   counts:=counts||jsonb_build_object('bothServices',summary->'bothServices',
     'roomAccounts',summary->'roomAccounts','rideAccounts',summary->'rideAccounts');
 END IF;
 RETURN job||jsonb_build_object('serviceUsage',counts);
END $$;
REVOKE ALL ON FUNCTION public.assistant_claim_before_seat_counts(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
