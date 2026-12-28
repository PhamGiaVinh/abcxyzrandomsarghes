-- Rollback: revoke the outer claim before restoring the previous wrapper.
-- Keep delivery rows intact. A correction must never cause a duplicate send.
BEGIN;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_reach;
REVOKE ALL ON FUNCTION public.assistant_claim_before_reach(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; snap jsonb; campaign jsonb; reach jsonb;
BEGIN
 job:=public.assistant_claim_before_reach(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report INTO STRICT snap FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 campaign:=snap->'privateCampaigns';
 reach:=snap->'telegramReach';
 IF campaign IS NOT NULL THEN
   job:=job||jsonb_build_object('privateCampaigns',jsonb_build_object(
    'accepted',jsonb_array_length(campaign->'accepted'),
    'accounts',jsonb_array_length(campaign->'accounts'),
    'responded',jsonb_array_length(campaign->'responded')));
 END IF;
 IF reach IS NOT NULL THEN
   job:=job||jsonb_build_object('telegramReach',jsonb_build_object(
    'privatePeers',jsonb_array_length(reach->'privatePeers'),
    'privateReplies',jsonb_array_length(reach->'privateReplies'),
    'channelPosts',jsonb_array_length(reach->'channelPosts')));
 END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
