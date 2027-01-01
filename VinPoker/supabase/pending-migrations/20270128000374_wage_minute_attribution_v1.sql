BEGIN;
-- K04 reporting only. Gates OFF. No payroll/payment/assignment writer changes.
-- ROLLBACK: disable capture_enabled and the frontend consumer; retain revisions.
-- Never roll back by editing employee pay or deleting allocation history.
DO $guard$ BEGIN
 IF to_regclass('floor_private.wage_allocation_policy_v1')IS NOT NULL
 OR to_regclass('floor_private.wage_allocation_snapshots_v1')IS NOT NULL
 OR to_regprocedure('public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid)')IS NOT NULL
 OR to_regprocedure('public.finance_get_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint)')IS NOT NULL
 OR to_regprocedure('floor_private.wage_split_saved_pt_v1(jsonb)')IS NOT NULL
 OR to_regprocedure('floor_private.wage_allocation_candidate_v1(uuid,timestamptz,timestamptz)')IS NOT NULL THEN
  RAISE EXCEPTION 'WAGE374_NEW_OBJECT_COLLISION';END IF;
 IF to_regclass('public.dealer_pt_wage_payments')IS NULL
 OR to_regclass('public.dealer_assignment_version_audit')IS NULL THEN
  RAISE EXCEPTION 'WAGE374_PREDECESSOR_REQUIRED';END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS floor_private.wage_allocation_policy_v1(
 club_id uuid PRIMARY KEY REFERENCES public.clubs(id),capture_enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS floor_private.wage_allocation_snapshots_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid NOT NULL REFERENCES public.clubs(id),
 period_from timestamptz NOT NULL,period_to timestamptz NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 actor_id uuid NOT NULL,request_id uuid NOT NULL,request_hash text NOT NULL,
 source_revision text NOT NULL,snapshot jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(club_id,period_from,period_to,revision),UNIQUE(actor_id,request_id),CHECK(period_to>=period_from)
);
ALTER TABLE floor_private.wage_allocation_policy_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.wage_allocation_snapshots_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.wage_allocation_policy_v1,floor_private.wage_allocation_snapshots_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.wage_allocation_immutable_v1()RETURNS trigger LANGUAGE plpgsql SET search_path='' SET TimeZone='UTC' AS $$
BEGIN RAISE EXCEPTION 'WAGE_ALLOCATION_IMMUTABLE' USING ERRCODE='42501';END $$;
CREATE TRIGGER wage_allocation_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.wage_allocation_snapshots_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.wage_allocation_immutable_v1();
REVOKE ALL ON FUNCTION floor_private.wage_allocation_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;

-- Private seam: its input is constructed from a saved server payment below.
-- Nothing accepts a client amount, percentage, minutes or tournament allocation.
CREATE FUNCTION floor_private.wage_split_saved_pt_v1(p_source jsonb)RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' SET TimeZone='UTC' AS $$
DECLARE
 segments jsonb:=p_source->'policy'->'rate_segments'; seg jsonb; parsed jsonb:='[]'; proof jsonb:='[]';
 weights jsonb:='[]'; part jsonb; detail jsonb; raw jsonb; atom record; context record;
 attendance uuid; dealer uuid; club uuid; starts timestamptz; ends timestamptz; seconds numeric;
 total_seconds numeric:=0; recognized boolean; malformed boolean:=false; reason text;
BEGIN
 IF p_source->>'kind'<>'dealer_pt_payment' THEN
  RETURN jsonb_build_object('weights',jsonb_build_array(jsonb_build_object('tournament_id',NULL,'name','Chưa phân bổ','seconds',1,'duration_known',false)),
    'reason','no_frozen_paid_work_context','proof',p_source->'financial_hash');END IF;
 IF coalesce((p_source->>'_audit_trusted')::boolean,false)IS NOT TRUE THEN
  RETURN jsonb_build_object('weights',jsonb_build_array(jsonb_build_object('tournament_id',NULL,'name','Chưa phân bổ','seconds',1,'duration_known',false)),
    'reason','server_audit_write_boundary_unverified','proof',false);END IF;
 BEGIN
  dealer:=(p_source->>'dealer_id')::uuid;club:=(p_source->>'club_id')::uuid;
  IF jsonb_typeof(segments)IS DISTINCT FROM 'array' OR jsonb_array_length(segments)=0 OR jsonb_array_length(segments)>10000 THEN malformed:=true;
  ELSE
   FOR seg IN SELECT value FROM jsonb_array_elements(segments) LOOP
    attendance:=(seg->>'attendance_id')::uuid;starts:=(seg->>'segment_start')::timestamptz;ends:=(seg->>'segment_end')::timestamptz;
    seconds:=(seg->>'elapsed_seconds')::numeric;
    IF attendance IS NULL OR starts IS NULL OR ends IS NULL OR seconds IS NULL
     OR NOT isfinite(starts) OR NOT isfinite(ends) OR seconds<=0 OR ends<=starts
     OR extract(epoch FROM ends-starts)IS DISTINCT FROM seconds THEN malformed:=true;EXIT;END IF;
    parsed:=parsed||jsonb_build_array(jsonb_build_object('attendance_id',attendance,'starts',starts,'ends',ends,'seconds',seconds));
    total_seconds:=total_seconds+seconds;
   END LOOP;
   IF total_seconds<=0 OR floor(total_seconds/60)IS DISTINCT FROM (p_source->>'minutes_paid')::numeric THEN malformed:=true;END IF;
   IF EXISTS(SELECT 1 FROM(SELECT(v->>'starts')::timestamptz starts_at,
    max((v->>'ends')::timestamptz)OVER(ORDER BY(v->>'starts')::timestamptz,(v->>'ends')::timestamptz,n
     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)prior_end
    FROM jsonb_array_elements(parsed)WITH ORDINALITY s(v,n))q WHERE starts_at<prior_end)THEN malformed:=true;END IF;
  END IF;
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR datetime_field_overflow
  OR invalid_datetime_format OR invalid_parameter_value THEN malformed:=true;
 END;
 IF malformed THEN RETURN jsonb_build_object('weights',jsonb_build_array(jsonb_build_object('tournament_id',NULL,'name','Chưa phân bổ','seconds',1,'duration_known',false)),
  'reason','unverified_saved_paid_segments','proof',segments);END IF;
 FOR seg IN SELECT value FROM jsonb_array_elements(parsed) LOOP
  attendance:=(seg->>'attendance_id')::uuid;starts:=(seg->>'starts')::timestamptz;ends:=(seg->>'ends')::timestamptz;
  SELECT jsonb_build_object('attendance',to_jsonb(a),'dealer_scope',d.club_id,
   'review',(SELECT to_jsonb(l)FROM public.audit_logs l WHERE l.club_id=club AND l.entity_type='dealer_attendance'
    AND l.entity_id=a.id AND l.action='manual_stale_shift_resolution' ORDER BY l.created_at DESC,l.id DESC LIMIT 1))
   INTO raw FROM public.dealer_attendance a JOIN public.dealers d ON d.id=a.dealer_id
   WHERE a.id=attendance AND a.dealer_id=dealer;
  proof:=proof||jsonb_build_array(raw);
  recognized:=raw IS NOT NULL AND(raw->>'dealer_scope')::uuid=club
   AND raw->'attendance'->>'status'='checked_out'
   AND isfinite((raw->'attendance'->>'check_in_time')::timestamptz)
   AND isfinite((raw->'attendance'->>'check_out_time')::timestamptz)
   AND(raw->'attendance'->>'check_in_time')::timestamptz<=starts
   AND(raw->'attendance'->>'check_out_time')::timestamptz>=ends
   AND(raw->'attendance'->>'check_out_time')::timestamptz<=statement_timestamp()
   AND coalesce(raw->'review'->'payload'->>'requires_payroll_review','false')<>'true';
  IF recognized IS NOT TRUE THEN
   weights:=weights||jsonb_build_array(jsonb_build_object('tournament_id',NULL,'name','Chưa phân bổ','seconds',seg->'seconds'));
   CONTINUE;
  END IF;
  -- Include every overlapping binding, including invalid/reserved ones. An
  -- invalid competing binding must not make the valid one look unique.
  SELECT coalesce(jsonb_agg(jsonb_build_object('assignment',to_jsonb(a),'session',to_jsonb(s),'tournament',to_jsonb(t),
   'table_club',g.club_id,'audit',(SELECT coalesce(jsonb_agg(to_jsonb(v)ORDER BY v.id),'[]')FROM public.dealer_assignment_version_audit v WHERE v.row_id=a.id))ORDER BY a.id),'[]')
   INTO detail FROM public.dealer_assignments a
   LEFT JOIN public.table_sessions s ON s.id=a.table_session_id
   LEFT JOIN public.tournaments t ON t.id=s.tournament_id
   LEFT JOIN public.game_tables g ON g.id=a.table_id
   WHERE a.attendance_id=attendance AND a.assigned_at<ends AND coalesce(a.released_at,ends)>starts;
  SELECT coalesce(jsonb_agg(x ORDER BY x::text),'[]')INTO part FROM(
   SELECT jsonb_build_object('start',b.break_start,'end',b.break_end,'row',to_jsonb(b))x FROM public.dealer_breaks b
   WHERE (b.attendance_id=attendance OR b.assignment_id IN(SELECT(binding.value->'assignment'->>'id')::uuid FROM jsonb_array_elements(detail)binding(value)))
    AND b.break_start<ends AND coalesce(b.break_end,ends)>starts
   UNION ALL SELECT jsonb_build_object('start',b.break_start,'end',b.break_end,'row',to_jsonb(b))FROM public.dealer_meal_breaks b
   WHERE b.attendance_id=attendance AND b.break_start<ends AND coalesce(b.break_end,ends)>starts
  )q;
  proof:=proof||jsonb_build_array(jsonb_build_object('contexts',detail,'breaks',part));
  FOR atom IN WITH boundaries AS(
   SELECT starts point UNION SELECT ends
   UNION SELECT greatest(starts,(x->'assignment'->>'assigned_at')::timestamptz)FROM jsonb_array_elements(detail)x
   UNION SELECT least(ends,coalesce((x->'assignment'->>'released_at')::timestamptz,ends))FROM jsonb_array_elements(detail)x
   UNION SELECT greatest(starts,least(ends,(x->'session'->>'opened_at')::timestamptz))FROM jsonb_array_elements(detail)x WHERE x->'session'->>'opened_at'IS NOT NULL
   UNION SELECT greatest(starts,least(ends,(x->'session'->>'closed_at')::timestamptz))FROM jsonb_array_elements(detail)x WHERE x->'session'->>'closed_at'IS NOT NULL
   UNION SELECT greatest(starts,(x->>'start')::timestamptz)FROM jsonb_array_elements(part)x
   UNION SELECT least(ends,coalesce((x->>'end')::timestamptz,ends))FROM jsonb_array_elements(part)x
  ),atoms AS(SELECT point a,lead(point)OVER(ORDER BY point)b FROM boundaries WHERE point IS NOT NULL)
   SELECT a,b FROM atoms WHERE b>a AND a>=starts AND b<=ends LOOP
   SELECT count(*)n,(jsonb_agg(x)->0)ctx INTO context FROM jsonb_array_elements(detail)x
    WHERE(x->'assignment'->>'assigned_at')::timestamptz<atom.b
    AND coalesce((x->'assignment'->>'released_at')::timestamptz,ends)>atom.a;
   raw:=context.ctx;
   recognized:=context.n=1 AND(raw->'assignment'->>'club_id')::uuid=club
    AND(raw->'assignment'->>'dealer_id')::uuid=dealer AND raw->'assignment'->>'status'='completed'
    AND(raw->'session'->>'club_id')::uuid=club AND(raw->>'table_club')::uuid=club
    AND raw->'session'->>'session_type'='tournament' AND(raw->'tournament'->>'club_id')::uuid=club
    AND raw->'assignment'->>'table_id'=raw->'session'->>'game_table_id'
    AND isfinite((raw->'session'->>'opened_at')::timestamptz)
    AND(raw->'session'->>'closed_at'IS NULL OR isfinite((raw->'session'->>'closed_at')::timestamptz))
    AND(raw->'session'->>'opened_at')::timestamptz<=atom.a
    AND coalesce((raw->'session'->>'closed_at')::timestamptz,statement_timestamp())>=atom.b
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')v WHERE v->>'new_status'='assigned' AND v->>'old_status'<>'assigned'
     AND(v->>'new_version')::integer=(v->>'old_version')::integer+1
     AND(v->>'new_version')::integer<(raw->'assignment'->>'version')::integer
     AND(v->>'changed_at')::timestamptz=(raw->'assignment'->>'assigned_at')::timestamptz)
    -- Checkout uses clock_timestamp() for release, while version-audit uses
    -- transaction now(). Bind the actual closing state transition to the
    -- CURRENT row version instead of inventing a timestamp tolerance. Any
    -- subsequent row correction needs renewed proof and remains unallocated.
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')v WHERE v->>'old_status'IN('assigned','on_break') AND v->>'new_status'='completed'
     AND(v->>'new_version')::integer=(v->>'old_version')::integer+1
     AND(v->>'new_version')::integer=(raw->'assignment'->>'version')::integer
     AND(v->>'changed_at')::timestamptz>=(raw->'assignment'->>'assigned_at')::timestamptz
     -- A skip-version swing-lock audit can also accompany a context edit.
     -- The closing audit must be the last observation, and execution/closing
     -- must be adjacent observations of this binding. Unknown intermediate
     -- edits cannot be reinterpreted as verified historical work.
     AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')later WHERE(later->>'id')::bigint>(v->>'id')::bigint)
     AND EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')e
      WHERE e->>'new_status'='assigned' AND e->>'old_status'<>'assigned'
       AND(e->>'new_version')::integer=(e->>'old_version')::integer+1
       AND(e->>'new_version')::integer=(v->>'old_version')::integer
       AND(e->>'changed_at')::timestamptz=(raw->'assignment'->>'assigned_at')::timestamptz
       AND(e->>'id')::bigint<(v->>'id')::bigint
       AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'audit')middle
        WHERE(middle->>'id')::bigint>(e->>'id')::bigint AND(middle->>'id')::bigint<(v->>'id')::bigint)))
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(part)x WHERE(x->>'start')::timestamptz<atom.b AND coalesce((x->>'end')::timestamptz,ends)>atom.a);
   weights:=weights||jsonb_build_array(jsonb_build_object('tournament_id',CASE WHEN recognized THEN raw->'session'->>'tournament_id'END,
    'name',CASE WHEN recognized THEN raw->'tournament'->>'name' ELSE 'Chưa phân bổ' END,'seconds',extract(epoch FROM atom.b-atom.a)));
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('weights',weights,'reason','verified_paid_minutes_or_unallocated','proof',proof);
END $$;
REVOKE ALL ON FUNCTION floor_private.wage_split_saved_pt_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION floor_private.wage_allocation_candidate_v1(p_club uuid,p_from timestamptz,p_to timestamptz)RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' SET TimeZone='UTC' AS $$
DECLARE src jsonb; split jsonb; rows jsonb:='[]'; items jsonb:='[]'; allocation jsonb; groups jsonb; totals jsonb; v_amount bigint;
 effective_to timestamptz:=least(p_to,statement_timestamp());
 audit_trusted boolean;
BEGIN
 -- Server history is not evidence if an API caller can forge its rows. A
 -- boundary drift invalidates the live candidate without rewriting history.
 SELECT c.relrowsecurity
  AND NOT(pg_catalog.pg_has_role('anon',c.relowner,'MEMBER')OR pg_catalog.pg_has_role('authenticated',c.relowner,'MEMBER'))
  AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN('anon','authenticated')AND(r.rolsuper OR r.rolbypassrls))
  AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy p CROSS JOIN LATERAL unnest(p.polroles)r(role_id)
   WHERE p.polrelid=c.oid AND p.polcmd<>'r' AND CASE WHEN r.role_id=0 THEN true ELSE
    pg_catalog.pg_has_role('anon',r.role_id,'MEMBER')OR pg_catalog.pg_has_role('authenticated',r.role_id,'MEMBER')END)
  INTO audit_trusted FROM pg_catalog.pg_class c WHERE c.oid='public.dealer_assignment_version_audit'::regclass;
 FOR src IN WITH source_rows AS(
  SELECT 'dealer_payroll' kind,dp.id,pp.club_id,dp.dealer_id,coalesce(dp.net_pay_vnd,0)::bigint amount,
   NULL::integer minutes,NULL::jsonb policy,md5(to_jsonb(dp)::text||to_jsonb(pp)::text)financial_hash
   FROM public.payroll_periods pp JOIN public.dealer_payroll dp ON dp.period_id=pp.id
   WHERE pp.club_id=p_club AND pp.period_start<=(effective_to AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND pp.period_end>=(p_from AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND coalesce(dp.status,'')<>'excluded'
  UNION ALL SELECT 'staff_ft',r.id,r.club_id,NULL,coalesce(r.net_vnd,0),NULL,NULL,md5(to_jsonb(r)::text)
   FROM public.staff_salary_runs r WHERE r.club_id=p_club AND r.employment_type='full_time' AND r.status IN('locked','paid')
    AND make_date(r.period_year,r.period_month,1)<=(effective_to AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    AND(make_date(r.period_year,r.period_month,1)+interval '1 month')::date>(p_from AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
  UNION ALL SELECT 'dealer_pt_payment',p.id,p.club_id,p.dealer_id,p.amount_vnd,p.minutes_paid,p.accrual_policy_snapshot,md5(to_jsonb(p)::text)
   FROM public.dealer_pt_wage_payments p WHERE p.club_id=p_club AND p.voided_at IS NULL AND p.paid_at BETWEEN p_from AND effective_to
  UNION ALL SELECT 'staff_pt_payment',p.id,p.club_id,NULL,p.amount_vnd,p.minutes_paid,NULL,md5(to_jsonb(p)::text)
   FROM public.staff_pt_wage_payments p WHERE p.club_id=p_club AND p.voided_at IS NULL AND p.paid_at BETWEEN p_from AND effective_to
 )SELECT jsonb_build_object('kind',kind,'id',id,'club_id',club_id,'dealer_id',dealer_id,'amount_vnd',amount,
   'minutes_paid',minutes,'policy',policy,'financial_hash',financial_hash)FROM source_rows ORDER BY kind,id LOOP
  v_amount:=(src->>'amount_vnd')::bigint;split:=floor_private.wage_split_saved_pt_v1(src||jsonb_build_object('_audit_trusted',audit_trusted));
  WITH weights AS(
   SELECT x->>'tournament_id' tid,max(x->>'name')name,sum((x->>'seconds')::numeric)seconds,
    bool_and(coalesce((x->>'duration_known')::boolean,true))duration_known
   FROM jsonb_array_elements(split->'weights')x GROUP BY x->>'tournament_id'
  ),shares AS(
   SELECT *,abs(v_amount::numeric)*seconds/sum(seconds)OVER()share FROM weights
  ),floors AS(
   SELECT *,floor(share)base,row_number()OVER(ORDER BY share-floor(share)DESC,tid NULLS LAST)rank
   FROM shares
  ),rounded AS(SELECT *,sign(v_amount::numeric)*(base+CASE WHEN rank<=abs(v_amount::numeric)-sum(base)OVER()THEN 1 ELSE 0 END)part_amount FROM floors)
  SELECT coalesce(jsonb_agg(jsonb_build_object('tournament_id',tid,'name',name,'verified_minutes',CASE WHEN duration_known THEN seconds/60 END,'amount_vnd',part_amount)ORDER BY tid NULLS LAST),'[]')
   INTO allocation FROM rounded;
  IF (SELECT coalesce(sum((x->>'amount_vnd')::numeric),0)FROM jsonb_array_elements(allocation)x)IS DISTINCT FROM v_amount::numeric THEN
   RAISE EXCEPTION 'WAGE_ALLOCATION_CONSERVATION_FAILED' USING ERRCODE='23514';END IF;
  rows:=rows||jsonb_build_array(jsonb_build_object('source',src,'split',split,'allocation',allocation));
  items:=items||allocation;
 END LOOP;
 SELECT coalesce(jsonb_agg(jsonb_build_object('tournament_id',tid,'name',name,'amount_vnd',amount,'verified_minutes',minutes)ORDER BY tid NULLS LAST),'[]')
  INTO groups FROM(SELECT x->>'tournament_id'tid,max(x->>'name')name,sum((x->>'amount_vnd')::numeric)amount,
   sum((x->>'verified_minutes')::numeric)minutes FROM jsonb_array_elements(items)x GROUP BY x->>'tournament_id')q;
 SELECT jsonb_build_object('source_cost_vnd',coalesce(sum((x->>'amount_vnd')::numeric),0),
  'allocated_vnd',coalesce(sum((x->>'amount_vnd')::numeric)FILTER(WHERE x->>'tournament_id'IS NOT NULL),0),
  'unallocated_vnd',coalesce(sum((x->>'amount_vnd')::numeric)FILTER(WHERE x->>'tournament_id'IS NULL),0))INTO totals
  FROM jsonb_array_elements(groups)x;
 RETURN jsonb_build_object('version',1,'club_id',p_club,'from',p_from,'to',p_to,'policy_version','verified_minutes_v1',
  'totals',totals,'groups',groups,'source_count',jsonb_array_length(rows),'sources',rows);
END $$;
REVOKE ALL ON FUNCTION floor_private.wage_allocation_candidate_v1(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.finance_capture_wage_allocation_v1(p_club_id uuid,p_from timestamptz,p_to timestamptz,p_expected_revision bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' SET TimeZone='UTC' AS $$
DECLARE actor uuid:=auth.uid();prior floor_private.wage_allocation_snapshots_v1%ROWTYPE;latest bigint;
 candidate jsonb;source_hash text;request_hash text;result jsonb;
BEGIN
 IF actor IS NULL OR NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=actor)
  OR EXISTS(SELECT 1 FROM public.club_accountants c WHERE c.club_id=p_club_id AND c.user_id=actor))THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_FORBIDDEN' USING ERRCODE='42501';END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_from>statement_timestamp()
  OR p_to-p_from>interval '366 days' OR p_expected_revision IS NULL OR p_expected_revision<0 OR p_request_id IS NULL THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_INVALID_INTENT' USING ERRCODE='22023';END IF;
 IF NOT coalesce((SELECT capture_enabled FROM floor_private.wage_allocation_policy_v1 WHERE club_id=p_club_id),false)THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_CAPTURE_DISABLED' USING ERRCODE='42501';END IF;
 request_hash:=md5(jsonb_build_array(p_club_id,p_from,p_to,p_expected_revision)::text);
 -- Only serializes derived report capture, never payroll/dealer source writes.
 PERFORM pg_advisory_xact_lock(hashtextextended('wage374-request:'||actor::text||':'||p_request_id::text,0));
 -- Revalidate authority/HOLD after an actual wait, before receipt replay.
 IF NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=actor)
  OR EXISTS(SELECT 1 FROM public.club_accountants c WHERE c.club_id=p_club_id AND c.user_id=actor))
  OR NOT coalesce((SELECT capture_enabled FROM floor_private.wage_allocation_policy_v1 WHERE club_id=p_club_id),false)THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_FORBIDDEN_OR_HELD' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM floor_private.wage_allocation_snapshots_v1 WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.request_hash<>request_hash THEN RAISE EXCEPTION 'WAGE_ALLOCATION_REQUEST_MISMATCH' USING ERRCODE='22023';END IF;
  RETURN(prior.snapshot-'sources')||jsonb_build_object('revision',prior.revision,'source_revision',prior.source_revision,'captured_at',prior.created_at);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('wage374-period:'||jsonb_build_array(p_club_id,p_from,p_to)::text,0));
 SELECT coalesce(max(revision),0)INTO latest FROM floor_private.wage_allocation_snapshots_v1
  WHERE club_id=p_club_id AND period_from=p_from AND period_to=p_to;
 IF latest<>p_expected_revision THEN RAISE EXCEPTION 'WAGE_ALLOCATION_STALE_REVISION' USING ERRCODE='40001';END IF;
 -- Candidate and final authority are read at the same calling-statement snapshot.
 SELECT floor_private.wage_allocation_candidate_v1(p_club_id,p_from,p_to)INTO candidate
 WHERE(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=actor)
  OR EXISTS(SELECT 1 FROM public.club_accountants c WHERE c.club_id=p_club_id AND c.user_id=actor))
  AND coalesce((SELECT capture_enabled FROM floor_private.wage_allocation_policy_v1 WHERE club_id=p_club_id),false);
 IF candidate IS NULL THEN RAISE EXCEPTION 'WAGE_ALLOCATION_FORBIDDEN_OR_HELD' USING ERRCODE='42501';END IF;
 source_hash:=md5(candidate::text);
 INSERT INTO floor_private.wage_allocation_snapshots_v1(club_id,period_from,period_to,revision,actor_id,request_id,request_hash,source_revision,snapshot)
  VALUES(p_club_id,p_from,p_to,latest+1,actor,p_request_id,request_hash,source_hash,candidate)RETURNING * INTO prior;
 result:=(candidate-'sources')||jsonb_build_object('revision',prior.revision,'source_revision',source_hash,'captured_at',prior.created_at);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid) TO authenticated;

CREATE FUNCTION public.finance_get_wage_allocation_v1(p_club_id uuid,p_from timestamptz,p_to timestamptz,p_revision bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET TimeZone='UTC' AS $$
DECLARE actor uuid:=auth.uid();saved floor_private.wage_allocation_snapshots_v1%ROWTYPE;current_hash text;
BEGIN
 IF actor IS NULL OR NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=actor)
  OR EXISTS(SELECT 1 FROM public.club_accountants c WHERE c.club_id=p_club_id AND c.user_id=actor))THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_FORBIDDEN' USING ERRCODE='42501';END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_from>statement_timestamp()
  OR p_to-p_from>interval '366 days' OR p_revision<1 THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_INVALID_PERIOD' USING ERRCODE='22023';END IF;
 SELECT * INTO saved FROM floor_private.wage_allocation_snapshots_v1 WHERE club_id=p_club_id
  AND period_from=p_from AND period_to=p_to AND(p_revision IS NULL OR revision=p_revision)ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT md5(floor_private.wage_allocation_candidate_v1(p_club_id,p_from,p_to)::text)INTO current_hash;
 RETURN(saved.snapshot-'sources')||jsonb_build_object('revision',saved.revision,'source_revision',saved.source_revision,
  'captured_at',saved.created_at,'source_current',current_hash=saved.source_revision);
END $$;
REVOKE ALL ON FUNCTION public.finance_get_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.finance_get_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint) TO authenticated;
COMMIT;
