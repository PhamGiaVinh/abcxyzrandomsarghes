BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_digest_payout_sources(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE t record; state jsonb; due numeric; total numeric:=0; items jsonb:='[]'; item jsonb;
BEGIN
 FOR t IN
   SELECT x.id,x.phase,x.event_id,x.deleted_at,
     (SELECT count(*) FROM public.tournament_payout_runs r WHERE r.tournament_id=x.id AND r.status='applied') AS runs,
     EXISTS(SELECT FROM public.tournament_prize_payments p WHERE p.tournament_id=x.id AND p.status='paid') AS paid,
     EXISTS(SELECT FROM public.tournament_entries e WHERE e.tournament_id=x.id AND e.finished_place IS NOT NULL) AS placed,
     EXISTS(SELECT FROM public.tournament_prizes p WHERE p.tournament_id=x.id) AS prizes,
     EXISTS(SELECT FROM public.multi_day_payout_finalizations_v1 f WHERE f.final_tournament_id=x.id) AS finalized,
     EXISTS(SELECT FROM private.multi_day_individual_obligations_v1 o WHERE o.tournament_id=x.id) AS individual
   FROM public.tournaments x WHERE x.club_id=p_club ORDER BY x.id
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
     SELECT jsonb_build_object('basis','global','event',f.event_id,'receipt',f.request_id,
       'closed',f.finalized_at,'overlay',f.recorded_overlay_vnd) INTO item
     FROM public.multi_day_payout_finalizations_v1 f
     WHERE f.event_id=t.event_id AND f.club_id=p_club AND f.final_tournament_id=t.id
       AND f.finalized_at<=statement_timestamp() AND f.recorded_overlay_vnd<=9007199254740991
       AND f.recorded_overlay_vnd::numeric=(state->>'recordedOverlayVnd')::numeric;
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
     SELECT jsonb_build_object('basis','ordinary','run',r.id) INTO item
     FROM public.tournament_payout_runs r WHERE r.tournament_id=t.id AND r.status='applied';
   END IF;
   IF item IS NULL OR due IS NULL OR due<0 OR due<>trunc(due) THEN RETURN NULL; END IF;
   total:=total+due;
   IF total>1000000000000 THEN RETURN NULL; END IF;
   items:=items||jsonb_build_array(item||jsonb_build_object('tour',t.id,'due',due::bigint));
 END LOOP;
 IF jsonb_array_length(items)>0 THEN RETURN jsonb_build_object('total',total::bigint,'rows',items); END IF;
 RETURN NULL;
EXCEPTION WHEN check_violation THEN
 IF SQLERRM <> 'multi_day_payout_correction_unreconciled' THEN RAISE; END IF;
 RETURN NULL;
WHEN raise_exception THEN
 -- A native multiday reconciliation refusal must never produce a partial total.
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_digest_payout_sources(uuid) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
