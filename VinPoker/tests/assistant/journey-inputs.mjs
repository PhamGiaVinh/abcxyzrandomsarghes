// Disposable TEST inventory after the last-ride race. Use a real /book menu for each stale selection.
export function journeyInputs(sql, restart) {
  const read = query => sql(query).trim();
  if (read("SELECT current_database(),current_user,inet_server_addr(),inet_server_port()")!==
    "vp_ai_00|vp_fixture|127.0.0.1|56483") throw Error("isolated journey fixture only");
  const club = "92000000-0000-4000-8000-000000000001";
  const stock = () => read("SELECT jsonb_agg(jsonb_build_array(id,reserved) ORDER BY id) FROM public.assistant_inventory");
  const records = () => read("SELECT jsonb_agg(to_jsonb(j) ORDER BY id) FROM public.assistant_journeys j");
  const initial = stock();
  const [ride,first,last] = read(`UPDATE public.assistant_inventory SET capacity=reserved+1 WHERE club_id='${club}';
    SELECT id FROM public.assistant_inventory WHERE club_id='${club}' ORDER BY starts_at`).split(/\r?\n/);
  if (![ride,first,last].every(s=>/^[a-f0-9-]{36}$/.test(s))) throw Error("expected three slots");
  const menu = restart("--room-menu",ride);
  const select = (n,action=menu.room,stamp="0") => restart("--selection",String(n),JSON.stringify(action),stamp);
  const confirm = (action,state) => restart("--check-room",JSON.stringify(action),state);
  const pass = (n,label) => {
    if (stock()!==initial) throw Error("stock changed T"+n);
    console.log("PASS T"+n+" journey webhook "+label);
  };
  const setSlot = (id,change) => {
    if (read("UPDATE public.assistant_inventory SET "+change+" WHERE id='"+id+"' RETURNING id")!==id)
      throw Error("slot setup");
  };
  const idOf = action => {
    const id = action.callback_query.data.slice(6);
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("missing journey id");
    return id;
  };
  const quote = select(241);
  const id = idOf(quote);
  setSlot(last,"price=502");
  const review = confirm(quote,"review");
  const row = JSON.parse(read("SELECT to_jsonb(j) FROM public.assistant_journeys j WHERE id='"+id+"'"));
  if (row.result.status!=="NEEDS_REVIEW" || row.result.confirmed_total!==0 || row.result.orders.length!==1 ||
    row.result.orders[0].status!=="NEEDS_REVIEW" || row.result.orders[0].reason!==undefined ||
    row.result.orders[0].id!==row.quote.orders[0].id || !review.includes(row.quote.orders[0].id) ||
    row.quote.total!==1001 || row.quote.orders[0].slots.map(s=>s.id).join()!==[first,last].join()) throw Error("repriced room");
  pass(241,"changed room price requires review");
  setSlot(last,"price=501");
  const expired = select(242);
  if (read("UPDATE public.assistant_journeys SET expires_at=now()-interval '1 second' WHERE id='"+
    idOf(expired)+"' AND result IS NULL RETURNING id")!==idOf(expired)) throw Error("expiry setup");
  const frozen = records();
  const notice = confirm(expired,"read");
  if (records()!==frozen) throw Error("read mutated journey");
  pass(242,"repeated expired lookup unchanged");
  if (confirm(expired,"expire")!==notice+"\n/journey "+idOf(expired) || records()!==frozen)
    throw Error("expired tap");
  pass(243,"expired confirmation offers fresh quote");
  function reject(n,label,action=menu.room,stamp) {
    if (!select(n,action,stamp) || records()!==frozen) throw Error("unexpected quote T"+n);
    pass(n,label);
  }
  const invalid = structuredClone(menu.room);
  const selected = invalid.callback_query.message.reply_markup.inline_keyboard.flat().filter(b=>b.callback_data.startsWith("jb_del:"));
  if (selected.length!==2) throw Error("room choices");
  selected[1].callback_data=selected[0].callback_data;
  reject(244,"duplicate night requests reselection",invalid);
  selected[1].callback_data="jb_del:";
  reject(245,"missing slot requests reselection",invalid);
  reject(246,"empty selection prompts guest",menu.empty);
  reject(247,"future menu refused");
  const prior = read(`SELECT floor(extract(epoch FROM confirmed_at))-1 FROM public.assistant_links
    WHERE club_id='${club}' AND bot=12 AND chat=81 AND revoked_at IS NULL
      AND confirmed_at>now()-interval '114 seconds'`);
  if (!/^[0-9]+$/.test(prior)) throw Error("pre-link window");
  reject(248,"menu before link refused",menu.room,prior);
  setSlot(ride,"starts_at=now()-interval '1 hour'");
  reject(249,"departed ride refused",menu.all);
  setSlot(last,"starts_at=starts_at+interval '1 hour'");
  reject(250,"inconsistent check-in times refused");
  setSlot(last,"starts_at=starts_at+interval '23 hours'");
  reject(251,"missing middle night refused");
  setSlot(last,"label='Twin revised'");
  reject(252,"renamed nonconsecutive room refused");
}
