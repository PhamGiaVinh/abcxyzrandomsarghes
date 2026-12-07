-- WIP prospective allocator. Requires funding foundation; default OFF remains.
-- NOT releasable until all paid readers, refund/report/Edge/UI and legacy fences qualify.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)'::regprocedure),chr(13),''))<>'26d4bb9c4b8881bbdc016f290a077c1b'
 OR md5(replace(pg_get_functiondef('private.v04_intent_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'b0276e6721ae094231d2af428bf34a96'
 OR md5(replace(pg_get_functiondef('public.cashier_tour_registration_insert_guard_v1()'::regprocedure),chr(13),''))<>'36fc1dac14cd6a60ac8fae76e6245059'
 OR to_regclass('private.v04_commits_v1') IS NOT NULL
 OR to_regclass('private.v04_allocations_v1') IS NOT NULL THEN
 RAISE EXCEPTION 'v04_allocation_parent_drift';END IF;
END $guard$;

CREATE TABLE private.v04_commits_v1(
 intent_id uuid PRIMARY KEY REFERENCES private.v04_intents_v1(id),
 registration_id uuid NOT NULL UNIQUE REFERENCES public.tournament_registrations(id),
 total_pay bigint NOT NULL CHECK(total_pay>0),free_rake_awarded boolean NOT NULL,
 actor_id uuid NOT NULL,committed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE private.v04_allocations_v1(
 intent_id uuid NOT NULL REFERENCES private.v04_commits_v1(intent_id),
 movement_id uuid NOT NULL REFERENCES public.cashier_buyin_movements(id),
 amount bigint NOT NULL CHECK(amount>0),PRIMARY KEY(intent_id,movement_id)
);
ALTER TABLE private.v04_commits_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.v04_allocations_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_commits_v1,private.v04_allocations_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_commit_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_commits_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE TRIGGER v04_allocation_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_allocations_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();

-- Deferred check sees the whole atomic commit, including every split receipt.
CREATE FUNCTION private.v04_conservation_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k uuid:=NEW.intent_id;c private.v04_commits_v1%ROWTYPE;i private.v04_intents_v1%ROWTYPE;
 r public.tournament_registrations%ROWTYPE;
BEGIN
 SELECT * INTO c FROM private.v04_commits_v1 WHERE intent_id=k;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=k;
 SELECT * INTO r FROM public.tournament_registrations WHERE id=c.registration_id;
 IF r.club_id IS DISTINCT FROM i.club_id OR r.tournament_id IS DISTINCT FROM i.tournament_id
 OR r.player_id IS DISTINCT FROM i.player_id OR r.total_pay IS DISTINCT FROM c.total_pay
 OR r.used_free_rake IS DISTINCT FROM c.free_rake_awarded
 OR c.total_pay>(i.quote->>'maximum_total')::bigint
 OR (SELECT coalesce(sum(a.amount),0) FROM private.v04_allocations_v1 a WHERE a.intent_id=k)<>c.total_pay
 OR EXISTS(SELECT 1 FROM private.v04_allocations_v1 a JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
  WHERE a.intent_id=k AND (m.v04_intent_id IS DISTINCT FROM k OR m.club_id IS DISTINCT FROM i.club_id
   OR m.tournament_id IS DISTINCT FROM i.tournament_id OR m.purpose<>'buyin_deposit_v2'
   OR m.direction<>'in' OR a.amount>m.amount)) THEN
 RAISE EXCEPTION 'v04_allocation_conservation_violation' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER v04_commit_conservation_v1 AFTER INSERT ON private.v04_commits_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_conservation_v1();
CREATE CONSTRAINT TRIGGER v04_allocation_conservation_v1 AFTER INSERT ON private.v04_allocations_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.v04_conservation_v1();

-- Invoker context distinguishes direct client INSERT from a definer-owned command.
-- No request claims or client-settable GUC can authorize an INSERT.
CREATE OR REPLACE FUNCTION public.cashier_tour_registration_insert_guard_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE club uuid;BEGIN
 SELECT club_id INTO club FROM public.tournaments WHERE id=NEW.tournament_id;
 IF current_user IN('authenticated','anon') AND
 (public.cashier_tour_active_v1(club) OR NEW.price_snapshot IS NOT NULL
 OR NEW.cashier_paid_at IS NOT NULL OR NEW.cashier_seating_error IS NOT NULL) THEN
 RAISE EXCEPTION 'Tour buy-in registration must be created by server';END IF;
 RETURN NEW;
END $$;

-- The invoker trigger must read the existing enabled boolean without table grants.
-- This read-only definer returns no money, actor data or write capability.
GRANT EXECUTE ON FUNCTION public.cashier_tour_active_v1(uuid) TO anon,authenticated;

CREATE FUNCTION private.v04_allocate_funding_v1(p_intent_id uuid,p_actor_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i private.v04_intents_v1%ROWTYPE;t public.tournaments%ROWTYPE;
 received bigint;payable bigint;waived boolean;registration uuid;remaining bigint;part bigint;
 m record;enabled boolean;snapshot jsonb;
BEGIN
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'v04_intent_missing';END IF;
 SELECT * INTO t FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT s.enabled INTO enabled FROM private.v04_settings_v1 s WHERE s.club_id=t.club_id FOR SHARE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF NOT public.is_club_cashier(p_actor_id,i.club_id) OR i.club_id IS DISTINCT FROM t.club_id THEN
 RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id) THEN RETURN;END IF;
 IF NOT coalesce(enabled,false) OR NOT public.cashier_tour_active_v1(i.club_id)
 OR i.status NOT IN('open','funding') OR i.expires_at<=clock_timestamp()
 OR t.status IN('completed','cancelled') OR public.is_tournament_registration_closed(t.id)
 OR NOT EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.player_id=i.player_id AND a.quote_hash=i.quote_hash)
 OR (i.quote->>'buy_in')::bigint IS DISTINCT FROM t.buy_in::bigint
 OR (i.quote->>'rake')::bigint IS DISTINCT FROM coalesce(t.rake_amount,0)::bigint
 OR (i.quote->>'service_fee')::bigint IS DISTINCT FROM coalesce(t.service_fee_amount,0)::bigint
 OR EXISTS(SELECT 1 FROM public.tournament_registrations r WHERE r.tournament_id=t.id AND r.player_id=i.player_id AND r.status IN('pending','confirmed')) THEN
 RETURN;END IF;
 waived:=coalesce(t.free_rake_enabled,false) AND coalesce(t.free_rake_used,0)<coalesce(t.free_rake_slots,0);
 payable:=(i.quote->>CASE WHEN waived THEN 'discounted_total' ELSE 'maximum_total' END)::bigint;
 SELECT coalesce(sum(amount),0) INTO received FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id AND purpose='buyin_deposit_v2' AND direction='in';
 IF received<payable THEN RETURN;END IF;
 snapshot:=jsonb_build_object('buy_in',t.buy_in,'rake',CASE WHEN waived THEN 0 ELSE coalesce(t.rake_amount,0) END,
 'waived_rake',CASE WHEN waived THEN coalesce(t.rake_amount,0) ELSE 0 END,'service_fee',coalesce(t.service_fee_amount,0),
 'platform_fee',0,'total_pay',payable,'free_rake_applied',waived,'funding_protocol','v04_allocations_v1');
 INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,platform_fixed_fee,total_pay,
 reference_code,status,used_free_rake,price_snapshot,cashier_paid_at)
 VALUES(t.id,i.player_id,i.club_id,t.buy_in,0,payable,i.reference_code,'pending',waived,snapshot,clock_timestamp()) RETURNING id INTO registration;
 INSERT INTO private.v04_commits_v1(intent_id,registration_id,total_pay,free_rake_awarded,actor_id)
 VALUES(i.id,registration,payable,waived,p_actor_id);
 remaining:=payable;
 FOR m IN SELECT id,amount FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id
 AND purpose='buyin_deposit_v2' AND direction='in' ORDER BY created_at,id LOOP
  EXIT WHEN remaining=0;part:=least(remaining,m.amount);
  INSERT INTO private.v04_allocations_v1(intent_id,movement_id,amount) VALUES(i.id,m.id,part);
  remaining:=remaining-part;
 END LOOP;
 IF remaining<>0 THEN RAISE EXCEPTION 'v04_insufficient_funding' USING ERRCODE='23514';END IF;
 IF waived THEN UPDATE public.tournaments SET free_rake_used=coalesce(free_rake_used,0)+1 WHERE id=t.id;END IF;
 UPDATE private.v04_intents_v1 SET status='committed' WHERE id=i.id;
END $$;

CREATE OR REPLACE FUNCTION private.v04_intent_receipt_v1(p_intent_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('ok',true,'workflow','v04_funding_v2','intent_id',i.id,'club_id',i.club_id,
 'tournament_id',i.tournament_id,'player_id',i.player_id,'reference_code',i.reference_code,'quote',i.quote,
 'quote_hash',i.quote_hash,'status',i.status,'expires_at',i.expires_at,
 'accepted',EXISTS(SELECT 1 FROM private.v04_quote_acceptance_v1 a WHERE a.intent_id=i.id AND a.quote_hash=i.quote_hash AND a.player_id=i.player_id),
 'received',f.received,'applied',coalesce(c.total_pay,0),'unallocated',f.received-coalesce(c.total_pay,0),
 'registration_id',c.registration_id,'free_rake_awarded',coalesce(c.free_rake_awarded,false),
 'admission_state',CASE WHEN c.intent_id IS NULL THEN 'not_committed' ELSE 'committed' END)
 FROM private.v04_intents_v1 i LEFT JOIN private.v04_commits_v1 c ON c.intent_id=i.id
 CROSS JOIN LATERAL(SELECT coalesce(sum(m.amount),0) received FROM public.cashier_buyin_movements m
 WHERE m.v04_intent_id=i.id AND m.purpose='buyin_deposit_v2' AND m.direction='in') f WHERE i.id=p_intent_id;
$$;

-- Exact parent checked above. Wire BOTH cash/bank through their shared real writer.
DO $wire$ DECLARE source text;changed text;BEGIN
 source:=pg_get_functiondef('private.v04_record_funding_v1(uuid,text,bigint,text,uuid,uuid)'::regprocedure);
 changed:=replace(source,'RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object(',
 'PERFORM private.v04_allocate_funding_v1(i.id,p_actor); RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object(');
 IF changed=source THEN RAISE EXCEPTION 'v04_funding_caller_contract_missing';END IF;
 EXECUTE changed;
END $wire$;
REVOKE ALL ON FUNCTION private.v04_conservation_v1(),private.v04_allocate_funding_v1(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
