BEGIN;
DROP FUNCTION public.assistant_owner_payout_sources(uuid,date,integer);
CREATE OR REPLACE FUNCTION public.assistant_capture_owner_digest_v2() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE due bigint; zone text; lo timestamptz; hi timestamptz; m jsonb; payload jsonb; h text;
 at_read timestamptz:=statement_timestamp(); calc text:='owner-daily-digest-v2.3.0';
 freshness text:='PARTIAL';
 warnings text[]:=ARRAY['PAYROLL_AMOUNT_UNAVAILABLE']; actions text[]:=ARRAY['REVIEW_PAYROLL_DATA'];
BEGIN
 IF NOT EXISTS(SELECT FROM public.assistant_daily_optins o JOIN public.clubs c
   ON c.id=o.club_id AND c.owner_id=o.owner_id AND c.status='approved'
   WHERE o.club_id=NEW.club_id AND o.digest_v2_enabled) THEN RETURN NEW; END IF;
 zone:=NEW.report->>'timezone';
 lo:=(NEW.business_day+time '06:00') AT TIME ZONE zone;
 hi:=(NEW.business_day+1+time '06:00') AT TIME ZONE zone;
 IF zone IS NULL OR (NEW.report->>'start')::timestamptz IS DISTINCT FROM lo
   OR (NEW.report->>'endExclusive')::timestamptz IS DISTINCT FROM hi
   OR (NEW.report->>'generatedAt')::timestamptz IS DISTINCT FROM at_read
   OR at_read < ((NEW.business_day+1+time '07:00') AT TIME ZONE zone) THEN RETURN NEW; END IF;
 m:=public.assistant_digest_metrics_v2(NEW.club_id,lo,hi);
 due:=public.assistant_digest_dealer_due(NEW.club_id);
 IF due IS NOT NULL THEN
   m:=jsonb_set(m,'{dealer_payroll_outstanding_vnd}',jsonb_build_object('state','AVAILABLE','value',due));
   warnings:=array_remove(warnings,'PAYROLL_AMOUNT_UNAVAILABLE');
   actions:=array_remove(actions,'REVIEW_PAYROLL_DATA');
 END IF;
 due:=public.assistant_digest_payout_due(NEW.club_id);
 IF due IS NOT NULL THEN
   m:=jsonb_set(m,'{payout_outstanding_vnd}',jsonb_build_object('state','AVAILABLE','value',due));
   IF due>0 THEN
     warnings:=array_append(warnings,'PAYOUT_OUTSTANDING');
     actions:=array_append(actions,'REVIEW_PAYOUT_OUTSTANDING');
   END IF;
 END IF;
 IF m#>>'{rake_paid_vnd,state}'='UNAVAILABLE' THEN
   warnings:=array_append(warnings,'REGISTRATION_FEE_SPLIT_UNAVAILABLE');
   actions:=array_append(actions,'REVIEW_LEGACY_REGISTRATIONS');
 END IF;
 IF m#>>'{fnb_net_revenue_vnd,state}'='UNAVAILABLE' THEN
   warnings:=array_append(warnings,'FNB_SOURCE_UNAVAILABLE');
   actions:=array_append(actions,'REVIEW_FNB_CONFIGURATION');
 END IF;
 IF (m#>>'{registered_players,value}')::int>(m#>>'{attendance_players,value}')::int THEN
   warnings:=array_append(warnings,'ATTENDANCE_BELOW_REGISTRATION');
   actions:=array_append(actions,'REVIEW_ATTENDANCE_GAP');
 END IF;
 -- A zero or a signed refund is a value. Only complete, available metrics
 -- qualify. This does not finalize money or remove outstanding actions.
 IF (SELECT count(*)=9 AND bool_and((value->>'state'='AVAILABLE'
       AND jsonb_typeof(value->'value')='number') IS TRUE) FROM jsonb_each(m))
 THEN freshness:='FRESH'; END IF;
 payload:=jsonb_build_object('business_date',NEW.business_day,'calculation_version',calc,
   'effective_timezone',zone,'window_start_utc',lo,'window_end_utc',hi,'freshness_state',freshness,
   'money_state','PROVISIONAL','metrics',m,'warning_codes',warnings,'action_codes',actions);
 -- Ordered canonical vector shared with automation-platform/src/lib/digest-snapshot-vector.js.
 SELECT encode(sha256(convert_to(concat_ws('|','OWNER_DAILY_DIGEST_V2',NEW.business_day::text,calc,zone,
   extract(epoch FROM lo)::bigint,extract(epoch FROM hi)::bigint,freshness,'PROVISIONAL',
   string_agg(coalesce(m->k->>'value','null')||'|'||(m->k->>'state'),'|' ORDER BY ord),
   array_to_string(warnings,','),array_to_string(actions,',')),'UTF8')),'hex') INTO h
 FROM unnest(ARRAY['registered_players','attendance_players','entries_count','staff_count','rake_paid_vnd',
   'service_fee_paid_vnd','fnb_net_revenue_vnd','payout_outstanding_vnd','dealer_payroll_outstanding_vnd'])
 WITH ORDINALITY AS keys(k,ord);
 NEW.digest_v2:=jsonb_build_object('artifact_id',gen_random_uuid(),'club_id',NEW.club_id,
   'artifact_type','OWNER_DAILY_DIGEST','schema_version',2,'snapshot_version',NEW.revision,
   'calculation_version',calc,'privacy_class','NO_PII','sensitivity','CLUB_CONFIDENTIAL',
   'generation_mode','DETERMINISTIC','approval_status','NOT_REQUIRED','source_data_hash',h,
   'input_hash',h,'output_hash',h,'content_sha256',h,'source_as_of',at_read,'generated_at',at_read,
   'expires_at',at_read+interval '24 hours','content_payload',payload);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_capture_owner_digest_v2() FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_digest_payout_due(p_club uuid)
RETURNS bigint LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE t record; state jsonb; due numeric; total numeric:=0; observed boolean:=false;
BEGIN
 FOR t IN
   SELECT x.id,x.phase,x.event_id,x.deleted_at,
     (SELECT count(*) FROM public.tournament_payout_runs r WHERE r.tournament_id=x.id AND r.status='applied') AS runs,
     EXISTS(SELECT FROM public.tournament_prize_payments p WHERE p.tournament_id=x.id AND p.status='paid') AS paid,
     EXISTS(SELECT FROM public.tournament_entries e WHERE e.tournament_id=x.id AND e.finished_place IS NOT NULL) AS placed,
     EXISTS(SELECT FROM public.tournament_prizes p WHERE p.tournament_id=x.id) AS prizes,
     EXISTS(SELECT FROM public.multi_day_payout_finalizations_v1 f WHERE f.final_tournament_id=x.id) AS finalized,
     EXISTS(SELECT FROM private.multi_day_individual_obligations_v1 o WHERE o.tournament_id=x.id) AS individual
   FROM public.tournaments x WHERE x.club_id=p_club
 LOOP
   IF NOT (t.runs>0 OR t.paid OR t.finalized OR t.individual OR (t.placed AND t.prizes)) THEN CONTINUE; END IF;
   IF t.deleted_at IS NOT NULL THEN RETURN NULL; END IF;
   IF t.phase='final' OR t.finalized OR t.individual THEN
     -- The global ledger already reconciles early individual payments.
     IF t.phase IS DISTINCT FROM 'final' OR NOT t.finalized OR NOT EXISTS(
       SELECT FROM public.tournament_events ev JOIN public.multi_day_payout_finalizations_v1 f ON f.event_id=ev.id
       WHERE ev.id=t.event_id AND ev.club_id=p_club AND ev.final_tournament_id=t.id
         AND f.club_id=p_club AND f.final_tournament_id=t.id
     ) OR EXISTS(SELECT FROM private.multi_day_individual_obligations_v1 o
       WHERE (o.event_id=t.event_id OR o.tournament_id=t.id)
         AND (o.event_id<>t.event_id OR o.tournament_id<>t.id)) THEN RETURN NULL; END IF;
     state:=private.multi_day_unified_obligation_accounting_v1(t.event_id);
     IF state->>'liabilityBasis' IS DISTINCT FROM 'GLOBAL'
       OR jsonb_typeof(state->'unpaidObligationVnd') IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
     due:=(state->>'unpaidObligationVnd')::numeric;
   ELSE
     IF t.phase IS NOT NULL OR t.runs<>1 OR NOT t.prizes THEN RETURN NULL; END IF;
     WITH places AS (
       SELECT position,count(*) AS n,min(amount) AS amount FROM public.tournament_prizes
       WHERE tournament_id=t.id GROUP BY position
     ), winners AS (
       SELECT finished_place AS position,count(*) AS n FROM public.tournament_entries
       WHERE tournament_id=t.id AND finished_place IS NOT NULL AND status<>'cancelled' GROUP BY finished_place
     ), paid AS (
       SELECT finished_place AS position,count(*) AS n,min(prize_amount) AS amount,
         bool_and(club_id=p_club AND multi_day_participation_id IS NULL AND paid_at<=statement_timestamp()) AS scoped
       FROM public.tournament_prize_payments WHERE tournament_id=t.id AND status='paid' GROUP BY finished_place
     )
     SELECT CASE WHEN bool_and((p.position>0 AND p.n=1 AND p.amount>=0 AND p.amount=trunc(p.amount)
       AND w.n=1 AND (s.n IS NULL OR (s.n=1 AND s.scoped AND s.amount=p.amount))) IS TRUE)
       AND min(p.position)=1 AND max(p.position)=count(*)
       AND count(*)=(SELECT r.itm_places FROM public.tournament_payout_runs r
         WHERE r.tournament_id=t.id AND r.status='applied')
       AND sum(p.amount)=(SELECT r.prize_pool_snapshot FROM public.tournament_payout_runs r
         WHERE r.tournament_id=t.id AND r.status='applied')
       THEN sum(p.amount-coalesce(s.amount,0)) END INTO due
     FROM places p FULL JOIN paid s USING(position) LEFT JOIN winners w ON w.position=p.position;
   END IF;
   IF due IS NULL OR due<0 OR due<>trunc(due) THEN RETURN NULL; END IF;
   total:=total+due;
   IF total>1000000000000 THEN RETURN NULL; END IF;
   observed:=true;
 END LOOP;
 IF observed THEN RETURN total::bigint; END IF;
 RETURN NULL;
EXCEPTION WHEN raise_exception THEN
 -- A native multiday reconciliation refusal must never produce a partial total.
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_digest_payout_due(uuid) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.assistant_digest_payout_sources(uuid);
COMMIT;
