-- Rollback: revoke service_role execute. Keep final receipts for replay.
BEGIN;
CREATE FUNCTION public.assistant_journey_cancel(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.assistant_journeys; checked timestamptz; outcome jsonb;
BEGIN
 SELECT q.* INTO j FROM public.assistant_journeys q JOIN public.assistant_links l ON l.id=q.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE q.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF j.result IS NOT NULL THEN RETURN j.result; END IF;
 IF EXISTS(SELECT FROM public.assistant_bundles WHERE journey=j.id) THEN
   RETURN jsonb_build_object('id',j.id,'status','BUNDLED');
 END IF;
 checked:=clock_timestamp();
 outcome:=jsonb_build_object('id',j.id,'checked_at',checked,
   'status',CASE WHEN j.expires_at<=checked THEN 'EXPIRED' ELSE 'CANCELLED' END);
 UPDATE public.assistant_journeys SET result=outcome WHERE id=j.id;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_cancel(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_journey_cancel(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
