-- WIP V04 status receipt: immutable gross facts plus separate refund/current status.
-- No claim of actual bank transport; surplus/uncommitted deposit returns remain separate.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR md5(replace(pg_get_functiondef('private.v04_intent_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'a4f98a97617f862e3bd61c5c6bf931bb' THEN RAISE EXCEPTION 'v04_refund_receipt_parent_drift';END IF;
END $parent$;
CREATE OR REPLACE FUNCTION private.v04_intent_receipt_v1(p_intent_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('ok',true,'workflow','v04_funding_v2','intent_id',i.id,'club_id',i.club_id,
 'tournament_id',i.tournament_id,'player_id',i.player_id,'reference_code',i.reference_code,'quote',i.quote,
 'quote_hash',i.quote_hash,'status',i.status,'expires_at',i.expires_at,
 'accepted',EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.quote_hash=i.quote_hash AND a.player_id=i.player_id),
 'received',f.received,'applied',coalesce(c.total_pay,0),'unallocated',f.received-coalesce(c.total_pay,0),
 'registration_id',c.registration_id,'free_rake_awarded',coalesce(c.free_rake_awarded,false),
 'registration_status',r.status,'refund_status',refund.status,
 'refunded_amount',returned.amount,'net_applied',coalesce(c.total_pay,0)-returned.amount,
 'admission_state',CASE WHEN c.intent_id IS NULL THEN 'not_committed' ELSE 'committed' END)
 FROM private.v04_intents_v1 i LEFT JOIN private.v04_commits_v1 c ON c.intent_id=i.id
 LEFT JOIN public.tournament_registrations r ON r.id=c.registration_id
 LEFT JOIN public.cashier_refund_requests refund ON refund.registration_id=c.registration_id
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) AS amount FROM public.cashier_buyin_movements m
 WHERE m.registration_id=c.registration_id AND m.purpose='refund' AND m.direction='out') returned
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) received FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in') f WHERE i.id=p_intent_id;
$$;
COMMIT;
