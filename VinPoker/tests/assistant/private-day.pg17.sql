-- Move synthetic receipt timestamps inside a rolled-back fixture transaction only.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-3;
 lo timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 accepted uuid; expected jsonb; report jsonb;
BEGIN
 SELECT t.attempt INTO STRICT accepted FROM public.assistant_private_recipients t
 JOIN public.assistant_private_responses r ON r.attempt=t.attempt
 WHERE t.state='accepted' AND t.message_id=701 AND r.reply_id=702;
 IF (SELECT count(*) FROM public.assistant_private_responses)<>1 THEN RAISE EXCEPTION 'reply count'; END IF;
 UPDATE public.assistant_private_recipients SET finished_at=lo WHERE finished_at IS NOT NULL;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '1 minute';
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 expected:=jsonb_build_object('accepted',jsonb_build_array(accepted),'accounts',jsonb_build_array(accepted),
   'responded',jsonb_build_array(accepted));
 report:=public.assistant_owner_support(a,d);
 IF report->'privateCampaigns' IS DISTINCT FROM expected OR
   public.assistant_owner_support(a,d) IS DISTINCT FROM report OR
   public.assistant_owner_support(a,d-1)->'privateCampaigns' IS DISTINCT FROM
     '{"accepted":[],"accounts":[],"responded":[]}'::jsonb THEN RAISE EXCEPTION 'private reach mismatch'; END IF;
END $$;
ROLLBACK;
