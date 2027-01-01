// Only the isolated Cashier fixture. Keep the original quote and check each rejection after restart.
export function registrationChecks(sql, runWebhook, tour, mode, bundle=false) {
  if (sql("SELECT current_database(),current_user,inet_server_addr(),inet_server_port()").trim() !==
    "vp_ai_00|vp_fixture|127.0.0.1|56483" || !/^[a-f0-9-]{36}$/.test(tour)) throw Error("isolated only");
  const player = "91000000-0000-4000-8000-000000000001";
  const run = (...args) => {
    const result = runWebhook(...args,mode);
    if (result.status !== 0) throw Error("registration fixture failed "+args[0]+" "+args[2]);
    return result.stdout.trim();
  };
  const preview = (n,price,id=tour) => run("--preview",id,String(n),price);
  const evidence = () => sql("SELECT jsonb_build_array("+
    "(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_registrations r),"+
    "(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.cashier_buyin_movements m),"+
    "(SELECT jsonb_agg(free_rake_used ORDER BY id) FROM public.tournaments),"+
    "(SELECT count(*) FROM public.assistant_registration_quotes WHERE registration_id IS NOT NULL))").trim();
  const baseline = evidence();
  const pass = (n,label) => {
    if (baseline !== evidence()) throw Error("unexpected Cashier change T"+n);
    console.log("PASS T"+n+" registration webhook "+label);
  };
  const reject = (offer,n,label) => {
    run("--declined",offer,String(n));
    pass(n,label);
  };
  const scope = " WHERE tournament_id='"+tour+"' AND player_id='"+player+"'";
  const tournament = " WHERE id='"+tour+"'";
  if (bundle) {
    const read = query => sql(query).trim();
    const slot = read("INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,price) "+
      "SELECT gen_random_uuid(),club_id,gen_random_uuid(),'room','Twin TEST',now()+interval '1 day',1,500 FROM public.tournaments"+tournament+" RETURNING id");
    const jid = read("SELECT public.assistant_journey_quote('92000000-0000-4000-8000-000000000002',12,81,2100,"+
      "floor(extract(epoch FROM now()))::bigint,ARRAY['"+slot+"'::uuid])->>'id'");
    if (!/^[a-f0-9-]{36}$/.test(jid)) throw Error("journey setup");
    const stock = () => read("SELECT reserved FROM public.assistant_inventory WHERE id='"+slot+"'");
    const group = " FROM public.assistant_bundles WHERE journey='"+jid+"'";
    const first = preview(2101,"1,100,000");
    sql("INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status) VALUES('"+tour+"','"+player+"',2,'online','busted')");
    const next = preview(2102,"1,100,000"), qid = JSON.parse(next).data.split(":")[1];
    const ambiguous = JSON.parse(run("--ambiguous",jid));
    if (!ambiguous.lookup.includes("Nếu có nhiều báo giá") || ambiguous.markup.inline_keyboard.length ||
      read("SELECT count(*)"+group)!=="0" || stock()!=="0") throw Error("ambiguous selection");
    pass(210,"multiple quotes require clarification");
    if (read("UPDATE public.assistant_registration_quotes SET expires_at=now()-interval '1 second' WHERE tournament_id='"+
      tour+"' AND request_id=2101 RETURNING id")!==JSON.parse(first).data.split(":")[1]) throw Error("first quote expiry");
    const offer = run("--joint",jid), shown = JSON.parse(offer);
    if (shown.data!=="bundle:"+jid || !["Re-entry","1,100,000 VND","Twin TEST","Σ 1,100,500 VND"].every(t=>shown.lookup.includes(t)) ||
      read("SELECT registration"+group)!==qid || stock()!=="0") throw Error("combined preview");
    pass(211,"one active quote and room with total");
    const separate = JSON.parse(run("--separate",next));
    if (separate.lookup!=="/bundle "+jid || separate.edits.length || stock()!=="0") throw Error("standalone");
    pass(212,"standalone redirected to bundle");
    const pair = JSON.parse(run("--commit-joint",offer)).edits;
    const snapshot = () => read("SELECT result"+group);
    const saved = snapshot(), result = JSON.parse(saved);
    const ref = result.registration.reference, room = result.services.orders[0].id;
    const retry = JSON.parse(run("--commit-joint",offer)).edits;
    if (result.status!=="CONFIRMED" || !/^REENTRY-[A-Z0-9]{8}$/.test(ref) || saved!==snapshot() ||
      pair.length!==2 || retry.length!==2 || !pair[0].includes("/ticket "+ref) || !pair[0].includes("/journey "+jid) ||
      ![...pair,...retry].every(t=>t===pair[0])) throw Error("repeated confirmation");
    console.log("PASS T213 registration webhook concurrent replay shares one receipt");
    const recovered = JSON.parse(run("--recover-joint",jid));
    if (recovered.lookup+"\n/bundle "+jid!==pair[0] || !recovered.lookup.includes(room) || !recovered.lookup.includes("1,100,000 VND") ||
      read("SELECT r.total_pay,e.entry_no,r.used_free_rake,r.status FROM public.tournament_registrations r "+
        "JOIN public.tournament_entries e ON e.id=r.source_entry_id AND e.tournament_id=r.tournament_id AND e.player_id=r.player_id "+
        "JOIN public.assistant_registration_quotes q ON q.registration_id=r.id WHERE r.tournament_id='"+tour+
        "' AND r.player_id='"+player+"' AND q.id='"+qid+"' AND r.reference_code='"+ref+"'")!=="1100000|2|f|pending") throw Error("receipt source");
    console.log("PASS T214 registration webhook recovered room and full price from second entry");
    const after = JSON.parse(evidence());
    if (stock()!=="1" || read("SELECT free_rake_used FROM public.tournaments"+tournament)!=="1" ||
      read("SELECT count(*) FROM public.tournament_registrations"+scope)!=="1" ||
      result.services.orders.length!==1 || result.services.orders[0].status!=="CONFIRMED" ||
      JSON.stringify(after[1])!==JSON.stringify(JSON.parse(baseline)[1])) throw Error("stock or Cashier");
    console.log("PASS T215 registration webhook one room one reentry unchanged rake and movements");
    return;
  }
  if (mode==="register") {
    const privileges = sql(`SELECT bool_and(
      NOT has_function_privilege('authenticated',signature,'EXECUTE') AND
      NOT has_function_privilege('anon',signature,'EXECUTE') AND
      has_function_privilege('service_role',signature,'EXECUTE'))
      FROM (VALUES ('public.assistant_register_confirm(uuid,bigint,bigint,uuid)'),
                   ('public.assistant_reentry_confirm(uuid,bigint,bigint,uuid)')) f(signature)`).trim();
    if (privileges!=="t" || baseline!==evidence()) throw Error("registration privileges");
    console.log("PASS T196 registration SQL browser roles excluded from both confirmations");
    const other = sql("SELECT id FROM public.tournaments WHERE club_id='92000000-0000-4000-8000-000000000001'").trim();
    if (!/^[a-f0-9-]{36}$/.test(other)) throw Error("foreign tournament");
    preview(197,"deny",other);
    pass(197,"foreign tournament withheld");
    const first = preview(198,"1,100,000");
    if (first!==preview(198,"1,100,000") || sql("SELECT count(*) FROM public.assistant_registration_quotes WHERE tournament_id='"+tour+"' AND request_id=198").trim()!=="1")
      throw Error("duplicate quote");
    pass(198,"same quote and price after replay");
    reject(first,199,"different chat denied");
    pass(200,"preview leaves Cashier unchanged");
    sql("UPDATE public.tournaments SET service_fee_amount=50000"+tournament);
    reject(first,201,"changed fee rejected");
    const next = preview(1202,"1,150,000");
    if(sql("UPDATE public.assistant_registration_quotes SET expires_at=now()-interval '1 second' WHERE tournament_id='"+tour+"' AND request_id=1202 RETURNING id").trim()!==JSON.parse(next).data.split(":")[1])
      throw Error("expiry setup");
    reject(next,202,"expired quote rejected");
  } else {
    sql("UPDATE public.tournament_entries SET status='seated'"+scope);
    preview(206,"deny");
    pass(206,"active entry denied");
    sql("UPDATE public.tournament_entries SET status='busted'"+scope);
    const offer = preview(1208,"1,100,000");
    const quote = JSON.parse(offer).data.split(":")[1];
    if (!/^[a-f0-9-]{36}$/.test(quote) || sql(`SET ROLE service_role;
      SELECT public.assistant_register_confirm('92000000-0000-4000-8000-000000000002',12,81,'${quote}') IS NULL;
      RESET ROLE;`).trim()!=="t" || baseline!==evidence() ||
      sql("SELECT registration_id IS NULL AND terms#>>'{price,reentry}'='true' FROM public.assistant_registration_quotes WHERE id='"+quote+"'").trim()!=="t")
      throw Error("reentry accepted as first registration");
    console.log("PASS T207 registration SQL wrong mode leaves webhook quote unused");
    const level = sql("SELECT coalesce(current_level::text,'NULL') FROM public.tournaments"+tournament).trim();
    if (!/^(NULL|[0-9]+)$/.test(level)) throw Error("fixture level");
    sql("UPDATE public.tournaments SET current_level=coalesce(late_reg_close_level,6)+1"+tournament);
    reject(offer,208,"late registration closed");
    sql("UPDATE public.tournaments SET current_level="+level+tournament);
    const fresh = preview(1209,"1,100,000");
    const entry = sql("SELECT id FROM public.tournament_entries"+scope).trim();
    if(!/^[a-f0-9-]{36}$/.test(entry)) throw Error("fixture source");
    sql("UPDATE public.tournament_entries SET id=gen_random_uuid()"+scope);
    reject(fresh,209,"changed source entry rejected");
    sql("UPDATE public.tournament_entries SET id='"+entry+"'"+scope);
  }
}
