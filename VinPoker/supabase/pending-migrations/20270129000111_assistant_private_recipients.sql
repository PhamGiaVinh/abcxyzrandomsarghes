-- Targeted replacement for unapplied 85. Apply at its dependency position before 86, never both.
-- Rollback: stop private senders and revoke RPC grants. Retain ambiguous attempts.
BEGIN;
CREATE TABLE public.assistant_private_batches(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), club_id uuid NOT NULL, post_id uuid NOT NULL,
 review uuid NOT NULL REFERENCES public.assistant_campaign_reviews(id), owner_id uuid NOT NULL,
 bot bigint NOT NULL CHECK(bot>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approved_at timestamptz, UNIQUE(club_id,post_id)
);
CREATE TABLE public.assistant_private_recipients(
 batch uuid REFERENCES public.assistant_private_batches(id), binding uuid, revision integer NOT NULL,
 attempt uuid UNIQUE, claimed_at timestamptz, finished_at timestamptz, message_id bigint CHECK(message_id>0),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','suppressed','sending','accepted','failed','unknown')),
 PRIMARY KEY(batch,binding), FOREIGN KEY(binding,revision) REFERENCES public.assistant_marketing_choices(binding,revision),
 CHECK((state='accepted')=(message_id IS NOT NULL))
);
ALTER TABLE public.assistant_private_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_private_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_private_batches,public.assistant_private_recipients FROM PUBLIC,anon,authenticated,service_role;

-- Only independently reviewed, text-only campaigns. Channel approval alone never queues a private send.
CREATE FUNCTION public.assistant_private_body(p_club uuid,p_review uuid,p_owner uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT m.body FROM public.assistant_campaign_reviews r
 JOIN public.marketing_posts m ON m.id=r.post_id AND m.club_id=r.club_id
 JOIN public.clubs c ON c.id=m.club_id
 WHERE r.id=p_review AND c.id=p_club AND c.owner_id=p_owner AND c.status='approved'
 AND r.reviewer=p_owner AND r.delegation IS NULL AND m.created_by IS DISTINCT FROM p_owner
 AND r.approved_at=m.approved_at AND m.approved_by=p_owner AND r.rejected_at IS NULL
 AND m.scheduled_at=r.send_at AND m.compliance_status='clean' AND m.status IN ('scheduled','processing','sent')
 AND r.snapshot=public.assistant_campaign_snapshot(m) AND m.channels ? 'telegram'
 AND m.media_urls='[]'::jsonb AND length(btrim(m.body))>0 AND length(m.body)<=2000
 FOR SHARE OF c,m,r
$$;
REVOKE ALL ON FUNCTION public.assistant_private_body(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_private_preview(p_club uuid,p_review uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE body text; bid uuid; owner_id uuid:=auth.uid(); n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_review::text,85));
 body:=public.assistant_private_body(p_club,p_review,owner_id);
 IF body IS NULL THEN RAISE insufficient_privilege; END IF;
 -- Serialize repeated previews without changing an approved audience.

 SELECT b.id INTO bid FROM public.assistant_private_batches b WHERE b.club_id=p_club AND b.review=p_review
 AND b.owner_id=auth.uid() AND b.bot=p_bot FOR UPDATE;
 IF FOUND THEN
   IF EXISTS(SELECT FROM public.assistant_private_batches WHERE id=bid AND approved_at IS NOT NULL
     OR id=bid AND created_at+interval '10 minutes'>clock_timestamp()) THEN
     SELECT count(*) INTO n FROM public.assistant_private_recipients WHERE batch=bid;
     RETURN jsonb_build_object('batch',bid,'body',body,'recipients',n);
   END IF;
   DELETE FROM public.assistant_private_recipients WHERE batch=bid AND state='queued';
   DELETE FROM public.assistant_private_batches WHERE id=bid AND approved_at IS NULL;
 END IF;
 INSERT INTO public.assistant_private_batches(club_id,post_id,review,owner_id,bot)
 SELECT p_club,r.post_id,p_review,owner_id,p_bot FROM public.assistant_campaign_reviews r WHERE r.id=p_review
 RETURNING id INTO bid;
 INSERT INTO public.assistant_private_recipients(batch,binding,revision)
 SELECT bid,l.id,x.revision FROM public.assistant_links l CROSS JOIN LATERAL
 (SELECT revision,enabled,notice_version FROM public.assistant_marketing_choices WHERE binding=l.id ORDER BY revision DESC LIMIT 1) x
 WHERE l.club_id=p_club AND l.bot=p_bot AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 AND x.enabled AND x.notice_version=1;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE invalid_parameter_value; END IF;
 RETURN jsonb_build_object('batch',bid,'body',body,'recipients',n);
END $$;

CREATE FUNCTION public.assistant_private_approve(p_club uuid,p_batch uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.assistant_private_batches;
BEGIN
 SELECT * INTO b FROM public.assistant_private_batches WHERE id=p_batch AND club_id=p_club AND owner_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR public.assistant_private_body(p_club,b.review,b.owner_id) IS NULL THEN RETURN false; END IF;
 IF b.approved_at IS NOT NULL THEN RETURN true; END IF;
 IF b.created_at+interval '10 minutes'<=clock_timestamp() THEN RETURN false; END IF;
 UPDATE public.assistant_private_batches SET approved_at=clock_timestamp() WHERE id=b.id;
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_private_claim(p_club uuid,p_batch uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.assistant_private_batches; item public.assistant_private_recipients; body text;
 token uuid:=gen_random_uuid(); peer bigint; due timestamptz;
BEGIN
 SELECT * INTO b FROM public.assistant_private_batches WHERE id=p_batch AND club_id=p_club AND bot=p_bot
 AND approved_at IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 body:=public.assistant_private_body(p_club,b.review,b.owner_id);
 SELECT send_at INTO due FROM public.assistant_campaign_reviews WHERE id=b.review;
 IF body IS NULL OR due>clock_timestamp() OR due+interval '24 hours'<=clock_timestamp() THEN RETURN NULL; END IF;
 SELECT * INTO item FROM public.assistant_private_recipients WHERE batch=p_batch AND state='queued'
 ORDER BY binding LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF public.assistant_marketing_allowed(p_club,item.binding,item.revision) IS NOT TRUE THEN
   UPDATE public.assistant_private_recipients SET state='suppressed',finished_at=clock_timestamp()
   WHERE batch=p_batch AND binding=item.binding;
   RETURN jsonb_build_object('suppressed',true);
 END IF;
 SELECT chat INTO STRICT peer FROM public.assistant_links WHERE id=item.binding AND bot=p_bot;
 UPDATE public.assistant_private_recipients SET state='sending',attempt=token,claimed_at=clock_timestamp()
 WHERE batch=p_batch AND binding=item.binding;
 RETURN jsonb_build_object('attempt',token,'chat',peer,'body',body);
END $$;

CREATE FUNCTION public.assistant_private_finish(p_club uuid,p_attempt uuid,p_state text,p_message bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_state IS NULL OR p_state NOT IN ('accepted','failed','unknown') OR
 (p_state='accepted')<>(p_message IS NOT NULL) OR p_message<=0 THEN RETURN false; END IF;
 UPDATE public.assistant_private_recipients t SET state=p_state,message_id=p_message,finished_at=clock_timestamp()
 FROM public.assistant_private_batches b WHERE b.club_id=p_club AND b.id=t.batch AND t.attempt=p_attempt AND t.state='sending';
 RETURN FOUND OR EXISTS(SELECT FROM public.assistant_private_recipients t JOIN public.assistant_private_batches b ON b.id=t.batch
 WHERE b.club_id=p_club AND t.attempt=p_attempt AND t.state=p_state AND t.message_id IS NOT DISTINCT FROM p_message);
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_preview(uuid,uuid,bigint),public.assistant_private_approve(uuid,uuid),
 public.assistant_private_claim(uuid,uuid,bigint),public.assistant_private_finish(uuid,uuid,text,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_preview(uuid,uuid,bigint),public.assistant_private_approve(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_private_claim(uuid,uuid,bigint),public.assistant_private_finish(uuid,uuid,text,bigint) TO service_role;
CREATE FUNCTION public.assistant_private_history(p_club uuid,p_batch uuid,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT jsonb_agg(to_jsonb(page) ORDER BY binding) FROM (
   SELECT r.binding,r.revision,r.state,r.attempt,r.claimed_at,r.finished_at,r.message_id
   FROM public.assistant_private_recipients r JOIN public.assistant_private_batches b ON b.id=r.batch
   WHERE b.club_id=p_club AND b.id=p_batch AND b.approved_at IS NOT NULL
   AND (p_after IS NULL OR r.binding>p_after) ORDER BY r.binding LIMIT 50
 ) page);
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_history(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_history(uuid,uuid,uuid) TO authenticated;
COMMIT;
