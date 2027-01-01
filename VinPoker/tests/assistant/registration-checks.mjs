// Only the isolated Cashier fixture. Keep the original quote and check each rejection after restart.
export function registrationChecks(sql, runWebhook, tour, mode) {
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
  if (mode==="register") {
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
