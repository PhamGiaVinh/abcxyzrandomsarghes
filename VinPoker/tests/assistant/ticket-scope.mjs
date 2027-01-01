// Only the disposable two-club fixture. Never emit ticket contents or actor identifiers.
export async function ticketScope(sql,check,ref,sign) {
  const read = query => sql(query).trim();
  if (read("SELECT current_database(),current_user,inet_server_addr(),inet_server_port()")!=="vp_ai_00|vp_fixture|127.0.0.1|56483" ||
    !/^VINREG[A-Z0-9]{8}$/.test(ref)) throw Error("isolated only");
  const rows = read(`SELECT s.tournament_id,s.entry_id,s.id,s.table_session_id,c.id,c.owner_id,
    (SELECT owner_id FROM public.clubs WHERE name='AI TEST B'),s.player_id,r.id,l.id
    FROM public.tournament_seats s JOIN public.seat_draw_receipts d ON d.seat_id=s.id
    JOIN public.tournament_registrations r ON r.tournament_id=s.tournament_id AND r.player_id=s.player_id
    JOIN public.clubs c ON c.id=r.club_id JOIN public.assistant_links l ON l.club_id=c.id AND l.actor=s.player_id
    WHERE d.receipt_code='TEST-SEAT' AND upper(r.reference_code)='${ref}' AND l.bot=111 AND l.chat=81`).split("|");
  if (rows.length!==10 || !rows.every(x=>/^[a-f0-9-]{36}$/.test(x))) throw Error("ticket fixture");
  const [tour,entry,seat,session,club,owner,other,player,registration,binding] = rows;
  async function rpc(actor,name,body) {
    const response = await fetch("http://127.0.0.1:56484/rpc/"+name,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated",actor)},
      body:JSON.stringify(body),redirect:"error"
    });
    if (!response.ok) throw Error(name+" status "+response.status);
    return response.json();
  }
  const floor = actor => rpc(actor,"get_current_floor_seat_ticket_v1",{
    p_tournament_id:tour,p_entry_id:entry,p_seat_id:seat
  });
  const cash = () => read(`SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_registrations r),
    (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.cashier_buyin_movements m))`);
  const before = cash();
  const ticket = (n,state,code=ref) => check("--ticket",code,state,String(n),"","scope");
  const pass = (n,label) => console.log("PASS T"+n+" ticket "+([220,221,223].includes(n)?"rpc":"webhook")+" "+label);
  ticket(216,"scope-cancelled","REENTRY-12345678");
  pass(216,"cancelled without refund");
  ticket(217,"original");
  ticket(217,"original");
  if (read("SELECT confirmed_at>now()-interval '55 seconds' FROM public.assistant_links WHERE id='"+binding+"'")!=="t")
    throw Error("pre-link test window elapsed");
  ticket(1217,"before-link");
  ticket(2217,"other");
  ticket(3217,"different-bot");
  pass(217,"bound reply and three exclusions");
  const tuple = await floor(owner);
  if (!tuple?.ok || tuple.table_session_id!==session || tuple.entry_id!==entry || tuple.seat_id!==seat ||
    tuple.table_number!==7 || tuple.seat_number!==4) throw Error("Floor tuple");
  ticket(219,"original");
  pass(219,"current session and seat agree");
  for (const [n,actor] of [[220,other],[221,player]]) {
    const result = await floor(actor);
    if (result?.error!=="actor_not_allowed" || "seat_number" in result || "table_number" in result) throw Error("Floor actor");
    pass(n,"actor denied without coordinates");
  }
  if (await rpc(owner,"assistant_my_registration",{p_club:club,p_registration:registration})!==null) throw Error("personal view");
  pass(223,"owner excluded from personal view");
  ticket(226,"future");
  pass(226,"future timestamp rejected");
  ticket(227,"malformed",ref+"9");
  pass(227,"malformed code requests correction");
  ticket(228,"unknown","VINREGZZZZZZZZ");
  pass(228,"unknown code withheld");
  ticket(229,"undated");
  pass(229,"no timestamp no ticket");
  sql(String.raw`\i tests/assistant/ticket-move.pg17.sql`);
  ticket(218,"review");
  pass(218,"no coordinates without proof");
  sql(String.raw`\i tests/assistant/ticket-proof.pg17.sql`);
  if ((await floor(owner))?.error!=="ticket_not_current") throw Error("stale seat");
  ticket(222,"scope-moved");
  pass(222,"prior seat rejected and new seat shown");
  sql("UPDATE public.table_sessions SET closed_at=now() WHERE id='"+session+"'");
  ticket(224,"review");
  pass(224,"closed session suppresses seat");
  if (await rpc(player,"assistant_unlink",{p_club:club,p_binding:binding})!==true) throw Error("unlink");
  ticket(225,"revoked");
  pass(225,"unlinked receipt withheld");
  sql(`INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
    VALUES('${club}','${other}',111,81,now()-interval '1 second')`);
  ticket(230,"revoked");
  if (read(`SELECT public.assistant_linked_registration('${club}',111,81,'${binding}','${registration}') IS NULL`)!=="t")
    throw Error("stale binding");
  pass(230,"prior binding unavailable after relink");
  if (cash()!==before) throw Error("Cashier mutated");
  sql(`DO $$
    DECLARE ids jsonb; snap jsonb;
    BEGIN
      SELECT jsonb_agg(id ORDER BY id) INTO ids FROM public.assistant_lookup_receipts
        WHERE binding='${binding}' AND bot=111 AND kind='ticket' AND message_id=5000+update_id
        AND update_id IN (216,217,218,219,222,224);
      INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
        VALUES('${club}',current_date-1,jsonb_build_object('start',now()-interval '1 day','endExclusive',now()))
        RETURNING report->'privateLookups' INTO snap;
      IF jsonb_array_length(ids) IS DISTINCT FROM 6 OR snap->'ticket' IS DISTINCT FROM ids
        OR jsonb_array_length(snap->'accounts') IS DISTINCT FROM 1 OR NOT (ids @> (snap->'accounts'))
        OR (SELECT count(*) FROM public.assistant_lookup_receipts)<>6
        THEN RAISE EXCEPTION 'Owner lookup sources'; END IF;
    END $$;`);
  console.log("PASS Owner six accepted tickets one account unchanged Cashier");
}
