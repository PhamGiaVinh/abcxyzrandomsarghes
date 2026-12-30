-- Keep prior delivery receipts immutable. Charge all effort, credit only original requests.
BEGIN;
ALTER FUNCTION public.assistant_compute_work(uuid,date,integer,date,date) RENAME TO assistant_work_before_followup;
CREATE FUNCTION public.assistant_compute_work(p_club uuid,p_day date,p_revision integer,p_from date,p_until date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb; items jsonb; total numeric; valid boolean;
BEGIN
 result:=public.assistant_work_before_followup(p_club,p_day,p_revision,p_from,p_until);
 WITH adjusted AS (
   SELECT ord, f.ticket IS NULL OR l.id IS NOT NULL AS ok,
     CASE WHEN l.id IS NULL THEN c ELSE c||jsonb_build_object('previous',f.previous,
       'saved',CASE WHEN c->>'saved' IS NOT NULL THEN -(c->>'handling')::numeric-(c->>'rework')::numeric END)
     END AS item
   FROM jsonb_array_elements(result->'cases') WITH ORDINALITY AS rows(c,ord)
   LEFT JOIN public.assistant_support_cases t ON t.id=(c->>'id')::uuid AND t.club_id=p_club
   LEFT JOIN public.assistant_case_followups f ON f.ticket=t.id
   LEFT JOIN public.assistant_support_cases p ON p.id=f.previous AND p.club_id=t.club_id
     AND p.bot_id=t.bot_id AND p.chat_id=t.chat_id AND p.closed_at<=t.opened_at
     AND f.recorded_at BETWEEN t.opened_at AND t.closed_at
   LEFT JOIN public.assistant_links l ON l.id=f.binding AND l.club_id=p.club_id
     AND l.bot=p.bot_id AND l.chat=p.chat_id AND l.confirmed_at<=p.opened_at
     AND (l.revoked_at IS NULL OR l.revoked_at>=f.recorded_at)
 )
 SELECT jsonb_agg(item ORDER BY ord),sum((item->>'saved')::numeric),bool_and(ok)
 INTO items,total,valid FROM adjusted;
 IF NOT valid THEN RAISE data_exception USING MESSAGE='Unreconciled follow-up'; END IF;
 IF items IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('cases',items,'savedSeconds',CASE WHEN result->>'savedSeconds' IS NOT NULL THEN total END);
END $$;
REVOKE ALL ON FUNCTION public.assistant_compute_work(uuid,date,integer,date,date),
 public.assistant_work_before_followup(uuid,date,integer,date,date) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_followup_effort;
REVOKE ALL ON FUNCTION public.assistant_claim_before_followup_effort(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; n bigint;
BEGIN
 job:=public.assistant_claim_before_followup_effort(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'effort' THEN RETURN job; END IF;
 SELECT count(*) INTO n FROM public.assistant_delivery_effort e
 CROSS JOIN LATERAL jsonb_array_elements(e.evidence->'cases') c
 WHERE e.attempt=(job->>'attempt')::uuid AND e.evidence->>'club'=p_club::text
 AND e.evidence->>'day'=job->>'day' AND e.evidence->'revision'=job->'revision' AND c ? 'previous';
 IF n>0 THEN RETURN jsonb_set(job,'{effort,followups}',to_jsonb(n)); END IF;
 RETURN job;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
