-- After 111, 87 and 126. Rollback: stop workers, revoke stop, restore the
-- previous summary and authenticated grant. Retain stops and suppressed rows.
BEGIN;
CREATE TABLE public.assistant_private_stops(
 batch uuid PRIMARY KEY REFERENCES public.assistant_private_batches(id),
 actor uuid NOT NULL, stopped_at timestamptz NOT NULL, suppressed bigint NOT NULL CHECK(suppressed>=0)
);
ALTER TABLE public.assistant_private_stops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_private_stops FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_private_stop(p_club uuid,p_batch uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n bigint; actor_id uuid:=auth.uid(); stamp timestamptz;
BEGIN
 PERFORM 1 FROM public.clubs c JOIN public.assistant_private_batches b ON b.club_id=c.id
 WHERE c.id=p_club AND c.owner_id=actor_id AND c.status='approved'
 AND b.id=p_batch AND b.approved_at IS NOT NULL FOR SHARE OF c,b;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_batch::text,131));
 IF EXISTS(SELECT FROM public.assistant_private_stops WHERE batch=p_batch) THEN RETURN true; END IF;
 -- Approved audiences are frozen. Lock in claim order, never skip a claimed
 -- row. A worker that already passed final authorization may still deliver.
 PERFORM 1 FROM public.assistant_private_recipients WHERE batch=p_batch
 AND state IN ('queued','sending') AND authorized_at IS NULL ORDER BY binding FOR UPDATE;
 stamp:=clock_timestamp();
 UPDATE public.assistant_private_recipients SET state='suppressed',finished_at=stamp
 WHERE batch=p_batch AND state IN ('queued','sending') AND authorized_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 INSERT INTO public.assistant_private_stops(batch,actor,stopped_at,suppressed) VALUES(p_batch,actor_id,stamp,n);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_stop(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_stop(uuid,uuid) TO authenticated;

ALTER FUNCTION public.assistant_private_summary(uuid,uuid) RENAME TO assistant_private_summary_before_stop;
REVOKE ALL ON FUNCTION public.assistant_private_summary_before_stop(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_private_summary(p_club uuid,p_batch uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 summary:=public.assistant_private_summary_before_stop(p_club,p_batch);
 IF summary IS NULL THEN RETURN NULL; END IF;
 RETURN summary||jsonb_build_object('stopped',(SELECT suppressed FROM public.assistant_private_stops WHERE batch=p_batch));
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_summary(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_summary(uuid,uuid) TO authenticated;
COMMIT;
