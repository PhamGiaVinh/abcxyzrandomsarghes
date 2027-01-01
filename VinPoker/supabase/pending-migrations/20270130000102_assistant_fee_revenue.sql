-- Whole-tournament fee revenue and confirmed bot subset, without ledger writes.
BEGIN;
DO $migration$
DECLARE fn constant regprocedure:='public.assistant_tour_funding(uuid,date,integer,uuid)'::regprocedure;
 body text; original text;
BEGIN
 SELECT replace(prosrc,chr(13),''),pg_get_functiondef(oid) INTO STRICT body,original
 FROM pg_proc WHERE oid=fn AND prosecdef AND prorettype='jsonb'::regtype;
 IF encode(sha256(convert_to(body,'UTF8')),'hex')<>'eab63f87631174215792de7315bc90d8f83629cb47904a6771b48e2604efa79b'
   OR has_function_privilege('anon',fn,'EXECUTE')
   OR has_function_privilege('service_role',fn,'EXECUTE')
   OR NOT has_function_privilege('authenticated',fn,'EXECUTE')
 THEN RAISE EXCEPTION 'funding contract drift'; END IF;
 original:=replace(original,chr(13),'');
 original:=replace(original,replace($part$funded numeric; receipts jsonb;$part$,chr(13),''),replace($part$funded numeric; receipts jsonb;
 fee_revenue numeric; bot_fee numeric; bot_count bigint;$part$,chr(13),''));
 original:=replace(original,replace($part$f.id IS NOT NULL refunded,m.ids,$part$,chr(13),''),replace($part$f.id IS NOT NULL refunded,m.ids,origin.confirmation,$part$,chr(13),''));
 original:=replace(original,replace($part$   LEFT JOIN public.cashier_refund_requests f ON f.registration_id=r.id$part$,chr(13),''),replace($part$   LEFT JOIN public.cashier_refund_requests f ON f.registration_id=r.id
   -- Match the original confirmed quote across the entire tournament, including prior days.
   -- Never attribute a refund, an ambiguous source or a later confirmation to the bot.
   LEFT JOIN LATERAL (
     SELECT jsonb_build_object('at',min(q.confirmed_at),'kind',
       CASE WHEN r.source_entry_id IS NULL THEN 'initial' ELSE 'reentry' END) confirmation
     FROM public.assistant_registration_quotes q
     JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=p_club AND l.actor=r.player_id
     WHERE f.id IS NULL AND q.registration_id=r.id AND q.tournament_id=p_tour
       AND l.confirmed_at<=q.confirmed_at AND (l.revoked_at IS NULL OR l.revoked_at>q.confirmed_at)
       AND q.confirmed_at>=r.committed_at AND q.confirmed_at<q.expires_at AND q.confirmed_at<=captured
       AND q.terms->'price'=r.price_snapshot
       AND ((r.source_entry_id IS NULL AND q.terms#>>'{price,reentry}' IS NULL)
         OR (q.terms#>>'{price,reentry}'='true' AND q.terms#>>'{price,source_entry_id}'=r.source_entry_id::text))
     HAVING count(*)=1
   ) origin ON true$part$,chr(13),''));
 original:=replace(original,replace($part$   jsonb_agg(jsonb_build_object('id',id,'refunded',refunded,'movements',ids) ORDER BY id)
 INTO totals,funded,receipts FROM checked$part$,chr(13),''),replace($part$   jsonb_agg(jsonb_build_object('id',id,'refunded',refunded,'movements',ids,'confirmation',confirmation,
     'fee',CASE WHEN refunded THEN 0 ELSE rake+fee END) ORDER BY id),
   sum(rake+fee) FILTER(WHERE NOT refunded),
   coalesce(sum(rake+fee) FILTER(WHERE confirmation IS NOT NULL),0),count(confirmation)
 INTO totals,funded,receipts,fee_revenue,bot_fee,bot_count FROM checked$part$,chr(13),''));
 original:=replace(original,replace($part$ RETURN base||totals||jsonb_build_object('state','verified','capturedAt',captured,'playerFunded',funded,$part$,chr(13),''),replace($part$ -- Finance rev_all counts the three rake channels plus service once. Platform and prize are separate.
 IF fee_revenue IS DISTINCT FROM (snap->>'rakeOnline')::numeric+(snap->>'rakeOffline')::numeric
   +(snap->>'rakeReentry')::numeric+(snap->>'serviceFee')::numeric THEN RETURN base; END IF;
 RETURN base||totals||jsonb_build_object('state','verified','capturedAt',captured,'playerFunded',funded,
   'feeRevenue',fee_revenue,'botFee',bot_fee,'botCount',bot_count,
   'afterSubsidy',CASE WHEN t.guarantee_amount IS NOT NULL THEN fee_revenue-greatest(t.guarantee_amount-funded,0) END,$part$,chr(13),''));
 EXECUTE original;
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid=fn) IS DISTINCT FROM 'f086d36aeb12039e73e3f7b93111ce988313c1991d8a083b3129a0da26ab6a52'
 THEN RAISE EXCEPTION 'funding proof drift'; END IF;
END $migration$;
COMMIT;
