-- Owner-only inspection. Never create a preview, a schedule or a private batch on open.
BEGIN;
CREATE FUNCTION public.assistant_marketing_review_detail(p_club uuid,p_kind text,p_id uuid,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE viewer uuid:=auth.uid(); r public.assistant_campaign_reviews; b public.assistant_private_batches;
 task jsonb; result jsonb; audience integer; eligible integer; content text;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=viewer AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_kind='campaign' THEN
   SELECT * INTO r FROM public.assistant_campaign_reviews
   WHERE club_id=p_club AND post_id=p_id AND (p_review IS NULL OR id=p_review)
   ORDER BY created_at DESC,id LIMIT 1;
 ELSIF p_kind='private' THEN
   SELECT * INTO b FROM public.assistant_private_batches
   WHERE id=p_id AND club_id=p_club AND owner_id=viewer;
   SELECT * INTO r FROM public.assistant_campaign_reviews
   WHERE id=b.review AND club_id=p_club AND post_id=b.post_id AND (p_review IS NULL OR id=p_review);
 ELSE RAISE invalid_parameter_value; END IF;
 IF r.id IS NULL OR r.reviewer IS DISTINCT FROM viewer OR r.delegation IS NOT NULL OR
    r.snapshot->>'creator'=viewer::text THEN RAISE insufficient_privilege; END IF;
 result:=jsonb_build_object('club',p_club,'viewer',viewer,'kind',p_kind,'id',p_id,
   'review',r.id,'post',r.post_id,'revision',r.revision::text,'send_at',r.send_at);
 -- A disconnected caller can recover its own exact decision, even after the task left the inbox.
 IF p_review IS NOT NULL THEN
   IF p_kind='private' AND b.approved_at IS NOT NULL THEN
     RETURN result||jsonb_build_object('status','approved','decided',b.approved_at);
   ELSIF p_kind='campaign' AND coalesce(r.approved_at,r.rejected_at) IS NOT NULL THEN
     RETURN result||jsonb_build_object('status',CASE WHEN r.approved_at IS NOT NULL THEN 'approved' ELSE 'rejected' END,
       'decided',coalesce(r.approved_at,r.rejected_at));
   END IF;
 END IF;
 SELECT x INTO task FROM jsonb_array_elements(public.assistant_approval_inbox(p_club)->'items') x
 WHERE x->>'kind'=p_kind AND x->>'id'=p_id::text AND x->>'stage'='review';
 IF task IS NULL OR task->>'revision' IS DISTINCT FROM r.revision::text OR
    (task->>'send_at')::timestamptz IS DISTINCT FROM r.send_at OR
    (task->>'deadline')::timestamptz<=clock_timestamp() THEN RAISE invalid_parameter_value; END IF;
 result:=result||jsonb_build_object('status','pending','task',task);
 IF p_kind='campaign' THEN
   IF r.id IS DISTINCT FROM (SELECT id FROM public.assistant_campaign_reviews
     WHERE post_id=p_id AND club_id=p_club ORDER BY created_at DESC,id LIMIT 1)
     OR r.approved_at IS NOT NULL OR r.rejected_at IS NOT NULL OR r.expires_at IS DISTINCT FROM
        (task->>'deadline')::timestamptz THEN RAISE invalid_parameter_value; END IF;
   RETURN result||jsonb_build_object('content',jsonb_build_object('title',r.snapshot->'title',
     'body',r.snapshot->'body','media',r.snapshot->'media','hashtags',r.snapshot->'hashtags','targets',r.snapshot->'targets'));
 END IF;
 content:=public.assistant_private_body(p_club,r.id,viewer);
 IF content IS NULL OR b.approved_at IS NOT NULL THEN RAISE invalid_parameter_value; END IF;
 SELECT count(*),count(*) FILTER(WHERE l.revoked_at IS NULL AND l.confirmed_at IS NOT NULL
   AND l.club_id=p_club AND l.bot=b.bot AND choice.enabled AND choice.notice_version=1 AND choice.revision=x.revision)
 INTO audience,eligible FROM public.assistant_private_recipients x
 JOIN public.assistant_links l ON l.id=x.binding
 LEFT JOIN LATERAL (SELECT revision,enabled,notice_version FROM public.assistant_marketing_choices
   WHERE binding=x.binding ORDER BY revision DESC LIMIT 1) choice ON true
 WHERE x.batch=b.id;
 IF audience<1 THEN RAISE invalid_parameter_value; END IF;
 RETURN result||jsonb_build_object('content',jsonb_build_object('body',content,'bot',b.bot,
   'recipients',audience,'eligible',eligible));
END $$;
REVOKE ALL ON FUNCTION public.assistant_marketing_review_detail(uuid,text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_marketing_review_detail(uuid,text,uuid,uuid) TO authenticated;
COMMIT;
