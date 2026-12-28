-- Rollback: revoke assistant_publish_shifts first, then drop both triggers and helper.
-- Preserve publication receipts. Manual writers share the club key with each other.
BEGIN;
CREATE FUNCTION public.assistant_schedule_writer_lock()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('schedule-writer:'||OLD.club_id::text,0))
   THEN RAISE lock_not_available; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF TG_OP='INSERT' OR NEW.club_id IS DISTINCT FROM OLD.club_id THEN
   IF NOT pg_try_advisory_xact_lock_shared(hashtextextended('schedule-writer:'||NEW.club_id::text,0))
   THEN RAISE lock_not_available; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_schedule_writer_lock() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_schedule_writer_lock BEFORE INSERT OR UPDATE OR DELETE ON public.dealer_schedule_runs
 FOR EACH ROW EXECUTE FUNCTION public.assistant_schedule_writer_lock();
CREATE TRIGGER assistant_schedule_writer_lock BEFORE INSERT OR UPDATE OR DELETE ON public.dealer_shift_assignments
 FOR EACH ROW EXECUTE FUNCTION public.assistant_schedule_writer_lock();

CREATE OR REPLACE FUNCTION public.assistant_publish_shifts(p_club_id uuid,p_work_date date,p_id uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE v public.assistant_shift_proposals; receipt public.assistant_shift_publications;
 zone_name text; roster_rows jsonb; n integer; p_assignments jsonb; result jsonb; run uuid;
BEGIN
 zone_name:=public.assistant_shift_access(p_club_id);
 IF p_work_date IS NULL OR NOT isfinite(p_work_date) OR NOT EXISTS(
 SELECT FROM public.clubs WHERE id=p_club_id AND (owner_id=auth.uid() OR public.is_club_admin(auth.uid(),p_club_id)))
 THEN RAISE insufficient_privilege; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('assistant-shifts:'||p_club_id::text||':'||(p_work_date-date '2000-01-01')::text,0));
 SELECT p.* INTO v FROM public.assistant_shift_proposals p JOIN public.assistant_shift_reviews r ON r.proposal_id=p.id
 WHERE p.id=p_id AND p.club_id=p_club_id AND p.work_date=p_work_date AND p.revision=p_revision
 AND r.decision='approved' AND r.reviewer=auth.uid() AND p.actor<>auth.uid();
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO receipt FROM public.assistant_shift_publications WHERE proposal_id=p_id;
 IF FOUND THEN RETURN to_jsonb(receipt); END IF;
 IF zone_name<>v.zone OR EXISTS(SELECT FROM public.assistant_shift_proposals WHERE club_id=p_club_id
 AND work_date=p_work_date AND revision>p_revision) THEN RAISE serialization_failure; END IF;
 p_assignments:=v.assignments;
 -- Project recurring template times onto the selected local day, including overnight windows.
 WITH matched AS (
 SELECT d.id,d.full_name,t.id AS template,t.label,x.role,x.scheduled_start_at AS starts,x.scheduled_end_at AS ends,
 date_trunc('minute',t.scheduled_start_at AT TIME ZONE zone_name)::time AS start_time,
 date_trunc('minute',t.scheduled_end_at AT TIME ZONE zone_name)::time AS end_time
 FROM jsonb_to_recordset(p_assignments) x(dealer_id uuid,template_id uuid,role text,scheduled_start_at timestamptz,scheduled_end_at timestamptz)
 JOIN public.dealers d ON d.id=x.dealer_id AND d.club_id=p_club_id AND d.status='active' AND d.deleted_at IS NULL
 JOIN public.dealer_shift_templates t ON t.id=x.template_id AND t.club_id=p_club_id AND t.active
 WHERE x.role IN ('Dealer','Lead') AND x.scheduled_end_at>x.scheduled_start_at
 FOR SHARE OF d,t
 )
 SELECT count(DISTINCT id),jsonb_agg(to_jsonb(m)-'start_time'-'end_time' ORDER BY starts,id)
 INTO n,roster_rows FROM matched m
 WHERE starts=((p_work_date+start_time) AT TIME ZONE zone_name)
 AND ends=(((p_work_date+(end_time<=start_time)::int)+end_time) AT TIME ZONE zone_name);
 IF n<>jsonb_array_length(p_assignments) THEN RAISE invalid_parameter_value; END IF;
 IF EXISTS(SELECT FROM jsonb_to_recordset(v.roster) x(id uuid,full_name text,label text,starts timestamptz)
 LEFT JOIN jsonb_to_recordset(roster_rows) y(id uuid,full_name text,label text) USING(id)
 WHERE y.id IS NULL OR x.full_name IS DISTINCT FROM y.full_name OR x.label IS DISTINCT FROM y.label
 OR x.starts<=clock_timestamp()) THEN RAISE serialization_failure; END IF;

 -- After acquiring the key, take a fresh snapshot for the conflict checks.
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE serialization_failure; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('schedule-writer:'||p_club_id::text,0))
 THEN RAISE lock_not_available; END IF;
 IF EXISTS(SELECT FROM public.dealer_schedule_runs WHERE club_id=p_club_id AND work_date=p_work_date AND status IN ('draft','published'))
 OR EXISTS(SELECT FROM public.dealer_shift_assignments a WHERE a.club_id=p_club_id
 AND a.status IN ('draft','published','confirmed','checked_in','closed') AND
 (a.work_date=p_work_date OR EXISTS(SELECT FROM jsonb_to_recordset(v.roster) x(id uuid,starts timestamptz,ends timestamptz)
 WHERE x.id=a.dealer_id AND x.starts<a.scheduled_end_at AND x.ends>a.scheduled_start_at)))
 THEN RAISE EXCEPTION 'schedule conflict' USING ERRCODE='40001'; END IF;
 result:=public.save_shift_run(p_club_id,p_work_date,v.solver,v.params,v.assignments);
 run:=(result->>'run_id')::uuid;
 IF run IS NULL OR result->>'outcome' IS DISTINCT FROM 'saved' OR (result->>'count')::int IS DISTINCT FROM n
 THEN RAISE EXCEPTION 'save failed'; END IF;
 result:=public.publish_shift_run(run);
 IF result->>'outcome' IS DISTINCT FROM 'published' OR (result->>'run_id')::uuid IS DISTINCT FROM run
 OR (result->>'count')::int IS DISTINCT FROM n OR NOT EXISTS(SELECT FROM public.dealer_schedule_runs
 WHERE id=run AND club_id=p_club_id AND work_date=p_work_date AND status='published')
 OR (SELECT count(*) FROM public.dealer_shift_assignments WHERE run_id=run)<>n
 OR EXISTS(SELECT x.id,x.template,x.role,x.starts,x.ends FROM jsonb_to_recordset(v.roster)
 x(id uuid,template uuid,role text,starts timestamptz,ends timestamptz)
 EXCEPT ALL SELECT dealer_id,template_id,role::text,scheduled_start_at,scheduled_end_at
 FROM public.dealer_shift_assignments WHERE run_id=run AND club_id=p_club_id AND work_date=p_work_date AND status='published')
 THEN RAISE EXCEPTION 'publication mismatch'; END IF;
 INSERT INTO public.assistant_shift_publications(proposal_id,run_id,publisher) VALUES(p_id,run,auth.uid()) RETURNING * INTO receipt;
 RETURN to_jsonb(receipt);
END $$;
REVOKE ALL ON FUNCTION public.assistant_publish_shifts(uuid,date,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_publish_shifts(uuid,date,uuid,integer) TO authenticated;
COMMIT;
