-- Owner triage only. Each detail view must still obtain the current version,
-- audience and permissions through its own preview and decision RPCs.
BEGIN;
CREATE FUNCTION public.assistant_approval_inbox(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE viewer_id uuid:=auth.uid(); cutoff timestamptz; items jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=viewer_id AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 cutoff:=clock_timestamp();
 WITH shifts AS (
   SELECT DISTINCT ON (work_date) * FROM public.assistant_shift_proposals
   WHERE club_id=p_club ORDER BY work_date,revision DESC
 ), agenda AS (
   SELECT v.* FROM public.assistant_agenda_versions v
   JOIN public.assistant_agenda_clubs c ON c.club_id=v.club_id
   WHERE v.club_id=p_club ORDER BY v.revision DESC LIMIT 1
 ), pending(kind,id,creator,revision,source,stage,deadline,work_day,send_at,post_id) AS (
   SELECT 'shift',s.id,s.actor,s.revision::text,s.solver,
     CASE WHEN r.decision IS NULL THEN 'review' ELSE 'publish' END,
     public.assistant_shift_deadline(s.roster),s.work_date,NULL::timestamptz,NULL::uuid
   FROM shifts s
   LEFT JOIN public.assistant_shift_reviews r ON r.proposal_id=s.id
   WHERE s.actor<>viewer_id AND (r.proposal_id IS NULL OR (r.decision='approved' AND r.reviewer=viewer_id))
     AND NOT EXISTS(SELECT FROM public.assistant_shift_publications WHERE proposal_id=s.id)
     AND NOT EXISTS(SELECT FROM public.dealer_schedule_runs d WHERE d.club_id=p_club
       AND d.work_date=s.work_date AND d.status='published')
     AND public.assistant_shift_deadline(s.roster)>cutoff
   UNION ALL
   SELECT 'agenda',v.id,v.actor,v.revision::text,v.source,
     CASE WHEN r.decision IS NULL THEN 'review' ELSE 'publish' END,
     v.expires_at,NULL,NULL,NULL
   FROM agenda v LEFT JOIN public.assistant_agenda_reviews r ON r.proposal=v.id
   WHERE v.actor<>viewer_id AND v.expires_at>cutoff
     AND (r.proposal IS NULL OR (r.decision='approve' AND r.reviewer=viewer_id))
     AND NOT EXISTS(SELECT FROM public.assistant_agenda_publications WHERE proposal=v.id)
   UNION ALL
   -- A changed post requires a fresh preview. Never expose the prior target or message.
   SELECT 'campaign',m.id,m.created_by,m.updated_at::text,m.source_kind,
     CASE WHEN m.compliance_status<>'clean' THEN 'check'
       WHEN r.reviewer=viewer_id AND r.delegation IS NULL AND r.approved_at IS NULL
         AND r.expires_at>cutoff AND r.snapshot=public.assistant_campaign_snapshot(m) THEN 'review'
       ELSE 'preview' END,
     CASE WHEN r.reviewer=viewer_id AND r.delegation IS NULL AND r.approved_at IS NULL
       AND r.expires_at>cutoff AND r.snapshot=public.assistant_campaign_snapshot(m) THEN r.expires_at END,
     NULL,CASE WHEN r.reviewer=viewer_id AND r.delegation IS NULL AND r.approved_at IS NULL AND r.expires_at>cutoff AND r.snapshot=public.assistant_campaign_snapshot(m) THEN r.send_at END,m.id
   FROM public.marketing_posts m
   LEFT JOIN LATERAL (
     SELECT * FROM public.assistant_campaign_reviews q
     WHERE q.club_id=m.club_id AND q.post_id=m.id ORDER BY q.created_at DESC,q.id LIMIT 1
   ) r ON r.revision=m.updated_at
   WHERE m.club_id=p_club AND m.status='draft' AND m.source_kind<>'manual'
     AND m.created_by IS DISTINCT FROM viewer_id AND r.rejected_at IS NULL
   UNION ALL
   SELECT 'private',b.id,m.created_by,r.revision::text,m.source_kind,'review',
     b.created_at+interval '10 minutes',NULL,r.send_at,m.id
   FROM public.assistant_private_batches b
   JOIN public.assistant_campaign_reviews r ON r.id=b.review AND r.club_id=b.club_id AND r.post_id=b.post_id
   JOIN public.marketing_posts m ON m.id=b.post_id AND m.club_id=b.club_id
   WHERE b.club_id=p_club AND b.owner_id=viewer_id AND b.approved_at IS NULL
     AND b.created_at+interval '10 minutes'>cutoff AND r.send_at+interval '24 hours'>cutoff
     AND public.assistant_private_body(p_club,r.id,viewer_id) IS NOT NULL
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(p)) ORDER BY deadline NULLS LAST,kind,id),'[]'::jsonb)
 INTO items FROM pending p;
 RETURN jsonb_build_object('club_id',p_club,'viewer',viewer_id,'as_of',cutoff,'items',items);
END $$;
REVOKE ALL ON FUNCTION public.assistant_approval_inbox(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_approval_inbox(uuid) TO authenticated;
COMMIT;
